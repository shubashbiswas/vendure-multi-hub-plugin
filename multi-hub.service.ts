import { Injectable, OnApplicationBootstrap } from '@nestjs/common';
import {
    Channel,
    ChannelService,
    ConfigService,
    CurrencyCode,
    LanguageCode,
    Logger,
    Permission,
    RequestContextService,
    RoleService,
    StockLocationService,
    TransactionalConnection,
    User,
} from '@vendure/core';

const loggerCtx = 'MultiHubPlugin';

@Injectable()
export class MultiHubService implements OnApplicationBootstrap {
    constructor(
        private connection: TransactionalConnection,
        private channelService: ChannelService,
        private stockLocationService: StockLocationService,
        private roleService: RoleService,
        private configService: ConfigService,
        private requestContextService: RequestContextService,
    ) {}

    async onApplicationBootstrap() {
        try {
            await this.initMultiHubEntities();
        } catch (err: any) {
            Logger.error(`Failed to initialize Multi-Hub entities: ${err?.message}`, loggerCtx, err?.stack);
        }
    }

    private getChannelDisplayName(channel: Channel): string {
        const raw = (channel.token || channel.code || '').trim();
        if (raw.length === 2) {
            try {
                const intlName = new Intl.DisplayNames(['en'], { type: 'region' }).of(raw.toUpperCase());
                if (intlName) return intlName;
            } catch {}
        }
        return raw.charAt(0).toUpperCase() + raw.slice(1);
    }

    private async initMultiHubEntities() {
        const { superadminCredentials } = this.configService.authOptions;
        const superAdminUser = await this.connection.rawConnection.getRepository(User).findOne({
            where: { identifier: superadminCredentials.identifier },
            relations: { roles: { channels: true } },
        });

        if (!superAdminUser) {
            Logger.warn('SuperAdmin user not found, skipping Multi-Hub entity bootstrap', loggerCtx);
            return;
        }

        const ctx = await this.requestContextService.create({
            apiType: 'admin',
            user: superAdminUser,
        });

        const defaultChannel = await this.channelService.getDefaultChannel(ctx);

        // 1. Ensure dedicated storefront Global Channel exists
        let channels = await this.channelService.findAll(ctx);
        const channelTokens = new Set(channels.items.map(c => c.token));

        if (!channelTokens.has('global')) {
            Logger.info('Creating Dedicated Global Storefront Channel (USD)', loggerCtx);
            await this.channelService.create(ctx, {
                code: 'global',
                token: 'global',
                defaultLanguageCode: LanguageCode.en,
                currencyCode: CurrencyCode.USD,
                pricesIncludeTax: false,
                defaultShippingZoneId: defaultChannel.defaultShippingZone?.id,
                defaultTaxZoneId: defaultChannel.defaultTaxZone?.id,
            });
            channels = await this.channelService.findAll(ctx);
        }

        // 2. Ensure Stock Locations and Regional Agent Roles exist dynamically for all regional channels
        const locations = await this.stockLocationService.findAll(ctx);
        const locationNames = new Set(locations.items.map(l => l.name.toLowerCase()));

        const roles = await this.roleService.findAll(ctx);
        const roleCodes = new Set(roles.items.map(r => r.code));

        const agentPermissions = [
            Permission.ReadCatalog,
            Permission.UpdateCatalog,
            Permission.ReadOrder,
            Permission.CreateOrder,
            Permission.UpdateOrder,
            Permission.ReadCustomer,
            Permission.ReadStockLocation,
            Permission.UpdateStockLocation,
        ];

        for (const channel of channels.items) {
            if (channel.code === '__default_channel__' || channel.code === 'global') {
                continue;
            }

            // Dynamically ensure stock location exists for each regional channel
            const displayName = this.getChannelDisplayName(channel);
            const hubName = `${displayName} Hub`;
            const countryCode = channel.code.length === 2 ? channel.code.toUpperCase() : (channel.token.length === 2 ? channel.token.toUpperCase() : 'BD');
            const hubCode = `${countryCode}_HUB`;
            const domesticCarrier = countryCode === 'BD' ? 'Pathao' : countryCode === 'IN' ? 'Delhivery' : 'Domestic Courier';
            const crossBorderCarrier = 'DHL Express';
            const standardTransitDays = countryCode === 'BD' ? 2 : 3;

            if (!locationNames.has(hubName.toLowerCase())) {
                Logger.info(`Creating StockLocation dynamically: ${hubName} (${hubCode})`, loggerCtx);
                await this.stockLocationService.create(ctx, {
                    name: hubName,
                    description: `Physical warehouse and dispatch center for ${displayName}`,
                    customFields: {
                        hubCode,
                        countryCode,
                        domesticCarrier,
                        crossBorderCarrier,
                        standardTransitDays,
                    },
                });
                locationNames.add(hubName.toLowerCase());
            }

            // Dynamically ensure regional agent role exists
            const roleCode = `${channel.code}-agent`;
            if (!roleCodes.has(roleCode)) {
                Logger.info(`Creating Role dynamically: ${roleCode}`, loggerCtx);
                await this.roleService.create(ctx, {
                    code: roleCode,
                    description: `Regional agent managing ${displayName} (${channel.code}) inventory and fulfillment`,
                    permissions: agentPermissions,
                    channelIds: [channel.id, defaultChannel.id],
                });
                roleCodes.add(roleCode);
            }
        }
    }
}
