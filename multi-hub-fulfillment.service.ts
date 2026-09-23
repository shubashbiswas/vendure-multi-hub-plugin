import { Injectable } from '@nestjs/common';
import {
    CreateFulfillmentResult,
    Fulfillment,
    ID,
    isGraphQlErrorResult,
    Logger,
    Order,
    OrderLine,
    OrderService,
    RequestContext,
    StockLocation,
    StockLocationService,
    TransactionalConnection,
} from '@vendure/core';

const loggerCtx = 'MultiHubFulfillmentService';

export interface HubGroupedLines {
    hubCode: string;
    carrier: string;
    lines: Array<{
        orderLineId: ID;
        quantity: number;
        line: OrderLine;
    }>;
}

@Injectable()
export class MultiHubFulfillmentService {
    constructor(
        private connection: TransactionalConnection,
        private orderService: OrderService,
        private stockLocationService: StockLocationService,
    ) {}

    /**
     * Inspects an Order and returns all order lines grouped by their physical origin supply hub.
     */
    groupOrderLinesByHub(order: Order, locations: StockLocation[] = []): Map<string, HubGroupedLines> {
        const groups = new Map<string, HubGroupedLines>();

        for (const line of order.lines || []) {
            const rawOrigin = ((line.productVariant?.product?.customFields as any)?.originHub || '').trim().toUpperCase();
            const hubCode = rawOrigin || 'DEFAULT_HUB';

            // Resolve matching carrier from StockLocation custom fields if available
            const matchingLoc = locations.find(l => {
                const locCode = (((l.customFields as any)?.hubCode || '') as string).trim().toUpperCase();
                return locCode === hubCode || l.name.toUpperCase().includes(hubCode);
            });

            const carrier = ((matchingLoc?.customFields as any)?.domesticCarrier as string) ||
                (hubCode.startsWith('BD') ? 'Pathao' : hubCode.startsWith('IN') ? 'Delhivery' : 'DHL Express');

            if (!groups.has(hubCode)) {
                groups.set(hubCode, {
                    hubCode,
                    carrier,
                    lines: [],
                });
            }

            groups.get(hubCode)!.lines.push({
                orderLineId: line.id,
                quantity: line.quantity,
                line,
            });
        }

        return groups;
    }

    /**
     * Determines whether an order contains items originating from multiple supply hubs.
     */
    isMultiHubOrder(order: Order): boolean {
        const hubs = new Set<string>();
        for (const line of order.lines || []) {
            const rawOrigin = ((line.productVariant?.product?.customFields as any)?.originHub || '').trim().toUpperCase();
            if (rawOrigin) {
                hubs.add(rawOrigin);
            }
        }
        return hubs.size > 1;
    }

    /**
     * Automatically splits an Order into distinct Fulfillment entities based on line item originHub.
     * Each origin hub receives its own dispatch record and tracking number.
     */
    async splitFulfillOrder(
        ctx: RequestContext,
        orderId: ID,
        trackingOverrides?: Record<string, { trackingCode?: string; carrier?: string }>,
    ): Promise<Fulfillment[]> {
        const order = await this.connection.getEntityOrThrow(ctx, Order, orderId, {
            relations: [
                'lines',
                'lines.productVariant',
                'lines.productVariant.product',
                'fulfillments',
                'fulfillments.lines',
                'fulfillments.lines.fulfillment',
            ],
        });

        const locations = (await this.stockLocationService.findAll(ctx)).items;
        const grouped = this.groupOrderLinesByHub(order, locations);
        const createdFulfillments: Fulfillment[] = [];

        Logger.info(
            `Splitting fulfillment for Order #${order.code} across ${grouped.size} origin hub(s)`,
            loggerCtx,
        );

        for (const [hubCode, group] of grouped.entries()) {
            const override = trackingOverrides?.[hubCode];
            const carrier = override?.carrier || group.carrier;
            const trackingCode = override?.trackingCode || `${hubCode}-${order.code}-${Date.now().toString().slice(-4)}`;

            const fulfillmentInput = {
                lines: group.lines.map(l => ({
                    orderLineId: l.orderLineId,
                    quantity: l.quantity,
                })),
                handler: {
                    code: 'manual-fulfillment',
                    arguments: [
                        { name: 'method', value: carrier },
                        { name: 'trackingCode', value: trackingCode },
                    ],
                },
            };

            const result = await this.orderService.createFulfillment(
                ctx,
                fulfillmentInput as any,
            );

            if (result instanceof Fulfillment) {
                createdFulfillments.push(result);
                Logger.info(
                    `Created Fulfillment #${result.id} for hub ${hubCode} via ${carrier} (tracking: ${trackingCode})`,
                    loggerCtx,
                );
            } else {
                Logger.warn(
                    `Failed to create fulfillment for hub ${hubCode} on order #${order.code}: ${JSON.stringify(result)}`,
                    loggerCtx,
                );
            }
        }

        // Tag order custom field if multi-hub order
        if (grouped.size > 1) {
            order.customFields = {
                ...order.customFields,
                isMultiHubOrder: true,
            };
            await this.connection.getRepository(ctx, Order).save(order);
        }

        return createdFulfillments;
    }
}
