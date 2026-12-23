import {
    CustomFieldConfig,
    LanguageCode,
    PluginCommonModule,
    Type,
    VendurePlugin,
} from '@vendure/core';
import { gql } from 'graphql-tag';
import { MultiHubStockLocationStrategy } from './strategies/multi-hub-stock-location.strategy';
import { MultiHubService } from './services/multi-hub.service';
import { MultiHubShopResolver } from './resolvers/multi-hub-shop.resolver';
import {
    multiHubShippingEligibilityChecker,
    multiHubShippingCalculator,
} from './shipping/multi-hub-shipping';
import { MultiHubFulfillmentService } from './services/multi-hub-fulfillment.service';
import { MultiHubAdminResolver } from './resolvers/multi-hub-admin.resolver';

export interface MultiHubPluginOptions {
    /**
     * Optional override for default hub shipping rates or metadata in future extensions.
     */
    defaultTransitDays?: number;
}

function appendUniqueCustomFields(
    existing: CustomFieldConfig[] | undefined,
    additions: CustomFieldConfig[]
): CustomFieldConfig[] {
    const base = existing || [];
    const existingNames = new Set(base.map(f => f.name));
    return [...base, ...additions.filter(f => !existingNames.has(f.name))];
}

const shopApiExtensions = gql`
    type AvailableMarket {
        id: ID!
        code: String!
        token: String!
        name: String!
        currencyCode: String!
        availableCurrencyCodes: [String!]!
        defaultLanguageCode: String!
        availableLanguageCodes: [String!]!
        pricesIncludeTax: Boolean!
    }

    extend type Query {
        availableMarkets: [AvailableMarket!]!
    }
`;

const adminApiExtensions = gql`
    type FulfillmentHub {
        id: ID!
        name: String!
        description: String
        hubCode: String
        countryCode: String
        domesticCarrier: String
        crossBorderCarrier: String
        standardTransitDays: Int
    }

    extend type Query {
        fulfillmentHubs: [FulfillmentHub!]!
        multiHubOrders(take: Int, skip: Int): OrderList!
    }

    extend type Mutation {
        updateProductOriginHub(productId: ID!, originHub: String!): Product!
        splitFulfillOrder(orderId: ID!): [Fulfillment!]!
    }
`;

@VendurePlugin({
    compatibility: '^3.0.0',
    imports: [PluginCommonModule],
    providers: [MultiHubService, MultiHubFulfillmentService],
    shopApiExtensions: {
        schema: shopApiExtensions,
        resolvers: [MultiHubShopResolver],
    },
    adminApiExtensions: {
        schema: adminApiExtensions,
        resolvers: [MultiHubAdminResolver],
    },
    configuration: config => {
        config.catalogOptions.stockLocationStrategy = new MultiHubStockLocationStrategy();
        config.shippingOptions.shippingEligibilityCheckers = [
            ...(config.shippingOptions.shippingEligibilityCheckers || []),
            multiHubShippingEligibilityChecker,
        ];
        config.shippingOptions.shippingCalculators = [
            ...(config.shippingOptions.shippingCalculators || []),
            multiHubShippingCalculator,
        ];
        config.customFields.Product = appendUniqueCustomFields(config.customFields.Product, [
            {
                name: 'originHub',
                type: 'string',
                public: true,
                nullable: true,
                defaultValue: '',
                description: [
                    {
                        languageCode: LanguageCode.en,
                        value: 'Origin supply hub code or identifier (e.g. BD_HUB, IN_HUB, AE_HUB, etc.)',
                    },
                ],
            },
        ]);
        config.customFields.Order = appendUniqueCustomFields(config.customFields.Order, [
            {
                name: 'isMultiHubOrder',
                type: 'boolean',
                public: true,
                defaultValue: false,
            },
        ]);
        config.customFields.StockLocation = appendUniqueCustomFields(
            config.customFields.StockLocation,
            [
                {
                    name: 'hubCode',
                    type: 'string',
                    public: true,
                    nullable: true,
                    description: [
                        {
                            languageCode: LanguageCode.en,
                            value: 'Hub identifier code (e.g. BD_HUB, IN_HUB, DUAL_HUB)',
                        },
                    ],
                },
                {
                    name: 'countryCode',
                    type: 'string',
                    public: true,
                    nullable: true,
                    description: [
                        {
                            languageCode: LanguageCode.en,
                            value: '2-letter ISO country code (e.g. BD, IN)',
                        },
                    ],
                },
                {
                    name: 'domesticCarrier',
                    type: 'string',
                    public: true,
                    nullable: true,
                    description: [
                        {
                            languageCode: LanguageCode.en,
                            value: 'Domestic courier (e.g. Pathao, Delhivery)',
                        },
                    ],
                },
                {
                    name: 'crossBorderCarrier',
                    type: 'string',
                    public: true,
                    nullable: true,
                    description: [
                        {
                            languageCode: LanguageCode.en,
                            value: 'Cross-border courier (e.g. DHL Express)',
                        },
                    ],
                },
                {
                    name: 'standardTransitDays',
                    type: 'int',
                    public: true,
                    nullable: true,
                    defaultValue: MultiHubPlugin.options.defaultTransitDays ?? 3,
                    description: [
                        {
                            languageCode: LanguageCode.en,
                            value: 'Standard delivery timeframe in days',
                        },
                    ],
                },
            ]
        );
        return config;
    },
    dashboard: './dashboard/index.tsx',
})
export class MultiHubPlugin {
    static options: MultiHubPluginOptions = {};

    static init(options: MultiHubPluginOptions = {}): Type<MultiHubPlugin> {
        this.options = options;
        return MultiHubPlugin;
    }
}
