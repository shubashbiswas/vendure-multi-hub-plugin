import { Args, Mutation, Query, Resolver } from '@nestjs/graphql';
import {
    Allow,
    Ctx,
    Fulfillment,
    ID,
    Order,
    OrderService,
    Permission,
    Product,
    ProductService,
    RequestContext,
    StockLocation,
    StockLocationService,
    TransactionalConnection,
} from '@vendure/core';
import { MultiHubFulfillmentService } from '../services/multi-hub-fulfillment.service';
import { FulfillmentHubDto } from '../types/multi-hub.types';

@Resolver()
export class MultiHubAdminResolver {
    constructor(
        private connection: TransactionalConnection,
        private stockLocationService: StockLocationService,
        private productService: ProductService,
        private orderService: OrderService,
        private fulfillmentService: MultiHubFulfillmentService,
    ) {}

    @Query()
    @Allow(Permission.ReadStockLocation, Permission.ReadCatalog)
    async fulfillmentHubs(@Ctx() ctx: RequestContext): Promise<FulfillmentHubDto[]> {
        const locations = await this.stockLocationService.findAll(ctx);
        return locations.items.map(loc => {
            const cf = (loc.customFields as any) || {};
            return {
                id: loc.id,
                name: loc.name,
                description: loc.description,
                hubCode: cf.hubCode || (loc.name.toUpperCase().includes('BANGLADESH') ? 'BD_HUB' : loc.name.toUpperCase().includes('INDIA') ? 'IN_HUB' : 'HUB'),
                countryCode: cf.countryCode || (loc.name.toUpperCase().includes('BANGLADESH') ? 'BD' : loc.name.toUpperCase().includes('INDIA') ? 'IN' : ''),
                domesticCarrier: cf.domesticCarrier || (loc.name.toUpperCase().includes('BANGLADESH') ? 'Pathao' : 'Delhivery'),
                crossBorderCarrier: cf.crossBorderCarrier || 'DHL Express',
                standardTransitDays: cf.standardTransitDays ?? 3,
            };
        });
    }

    @Query()
    @Allow(Permission.ReadOrder)
    async multiHubOrders(
        @Ctx() ctx: RequestContext,
        @Args('take', { nullable: true }) take?: number,
        @Args('skip', { nullable: true }) skip?: number,
    ) {
        const locations = (await this.stockLocationService.findAll(ctx)).items;
        const orders = await this.orderService.findAll(ctx, {
            take: take ?? 50,
            skip: skip ?? 0,
            filter: {
                active: { eq: false },
            },
        });

        // Filter and augment with multiHub metadata
        const multiHubItems = orders.items.filter(order => this.fulfillmentService.isMultiHubOrder(order));

        return {
            items: multiHubItems,
            totalItems: multiHubItems.length,
        };
    }

    @Mutation()
    @Allow(Permission.UpdateCatalog)
    async updateProductOriginHub(
        @Ctx() ctx: RequestContext,
        @Args('productId') productId: ID,
        @Args('originHub') originHub: string,
    ): Promise<Product> {
        return this.productService.update(ctx, {
            id: productId,
            customFields: { originHub },
        });
    }

    @Mutation()
    @Allow(Permission.UpdateOrder)
    async splitFulfillOrder(
        @Ctx() ctx: RequestContext,
        @Args('orderId') orderId: ID,
    ): Promise<Fulfillment[]> {
        return this.fulfillmentService.splitFulfillOrder(ctx, orderId);
    }
}
