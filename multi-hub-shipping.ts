import {
    LanguageCode,
    ShippingCalculator,
    ShippingEligibilityChecker,
} from '@vendure/core';

export const multiHubShippingEligibilityChecker = new ShippingEligibilityChecker({
    code: 'multi-hub-shipping-eligibility-checker',
    description: [
        { languageCode: LanguageCode.en, value: 'Checks shipping eligibility for multi-hub regional routing' },
    ],
    args: {
        allowedRegion: {
            type: 'string',
            defaultValue: 'ALL',
            description: [{ languageCode: LanguageCode.en, value: 'Allowed country code (e.g. BD, IN) or ALL' }],
        },
    },
    check: (ctx, order, args) => {
        if (!order.shippingAddress?.countryCode) {
            return true;
        }
        if (args.allowedRegion === 'ALL') {
            return true;
        }
        return order.shippingAddress.countryCode.toUpperCase() === args.allowedRegion.toUpperCase();
    },
});

export const multiHubShippingCalculator = new ShippingCalculator({
    code: 'multi-hub-shipping-calculator',
    description: [
        { languageCode: LanguageCode.en, value: 'Calculates shipping fees based on single-hub vs. split-hub parcels' },
    ],
    args: {
        domesticRate: {
            type: 'int',
            defaultValue: 120, // minor currency units (e.g. 120 BDT or 120 INR)
            description: [{ languageCode: LanguageCode.en, value: 'Domestic flat rate (in minor currency units)' }],
        },
        internationalRatePerHub: {
            type: 'int',
            defaultValue: 2500, // minor currency units (e.g. $25.00 USD)
            description: [{ languageCode: LanguageCode.en, value: 'International shipping rate per originating supply hub' }],
        },
    },
    calculate: (ctx, order, args) => {
        const destCountry = order.shippingAddress?.countryCode?.toUpperCase();
        const hubsInOrder = new Set<string>();

        for (const line of order.lines) {
            const originHub = (line.productVariant.product?.customFields as any)?.originHub || '';
            if (originHub) {
                hubsInOrder.add(originHub);
            }
        }

        const isDomestic = Boolean(
            destCountry &&
            hubsInOrder.size === 1 &&
            Array.from(hubsInOrder).every(hub => {
                const h = hub.toUpperCase();
                return (
                    h === destCountry ||
                    h.startsWith(`${destCountry}_`) ||
                    h.startsWith(`${destCountry} `) ||
                    h.includes(destCountry)
                );
            })
        );

        if (isDomestic) {
            return {
                price: args.domesticRate,
                priceIncludesTax: ctx.channel.pricesIncludeTax,
                taxRate: 0,
            };
        }

        // Cross-border / international: rate per physical supply hub
        const hubCount = Math.max(1, hubsInOrder.size);
        const price = args.internationalRatePerHub * hubCount;

        return {
            price,
            priceIncludesTax: ctx.channel.pricesIncludeTax,
            taxRate: 0,
        };
    },
});
