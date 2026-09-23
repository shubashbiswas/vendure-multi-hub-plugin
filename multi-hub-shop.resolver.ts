import { Ctx, RequestContext, TransactionalConnection, Channel, Country } from '@vendure/core';
import { Query, Resolver } from '@nestjs/graphql';

function normalizeString(val: string): string {
    return (val || '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

@Resolver()
export class MultiHubShopResolver {
    private countryCache: { code: string; name: string; normalizedName: string }[] | null = null;

    constructor(private connection: TransactionalConnection) {}

    private async getCountries(ctx: RequestContext) {
        if (!this.countryCache) {
            const countries = await this.connection.getRepository(ctx, Country).find({
                relations: ['translations'],
            });
            this.countryCache = countries.map(c => {
                const trans = c.translations?.find(t => t.languageCode === ctx.languageCode)?.name ||
                              c.translations?.[0]?.name || '';
                let intl = '';
                if (c.code && c.code.length === 2) {
                    try {
                        intl = new Intl.DisplayNames(['en'], { type: 'region' }).of(c.code.toUpperCase()) || '';
                    } catch {}
                }
                const name = trans || intl || c.code;
                return {
                    code: c.code.toLowerCase(),
                    name,
                    normalizedName: normalizeString(name),
                };
            });
        }
        return this.countryCache;
    }

    private resolveMarket(
        channel: Channel,
        countries: { code: string; name: string; normalizedName: string }[]
    ): { slug: string; name: string } {
        const rawCode = (channel.code || '').trim().toLowerCase();
        const rawToken = (channel.token || '').trim().toLowerCase();

        if (rawCode === '__default_channel__' || rawCode === 'global' || rawToken === 'global') {
            return { slug: 'global', name: 'Global' };
        }

        // 1. Check if shipping zone has a single country member
        if (channel.defaultShippingZone?.members?.length === 1) {
            const member = channel.defaultShippingZone.members[0];
            if (member?.code && member.code.length === 2) {
                const iso = member.code.toLowerCase();
                const matched = countries.find(c => c.code === iso);
                let intl = '';
                try {
                    intl = new Intl.DisplayNames(['en'], { type: 'region' }).of(member.code.toUpperCase()) || '';
                } catch {}
                return {
                    slug: iso,
                    name: matched?.name || intl || member.name || member.code,
                };
            }
        }

        // 2. Exact match against 2-letter ISO code in database
        if (rawCode.length === 2) {
            const match = countries.find(c => c.code === rawCode);
            if (match) return { slug: match.code, name: match.name };
            try {
                const intlName = new Intl.DisplayNames(['en'], { type: 'region' }).of(rawCode.toUpperCase());
                if (intlName) return { slug: rawCode, name: intlName };
            } catch {}
            return { slug: rawCode, name: channel.code };
        }

        // 3. Match channel code or token against normalized country names from Vendure's database
        const normCode = normalizeString(rawCode);
        const normToken = normalizeString(rawToken);

        const nameMatch = countries.find(
            c => c.normalizedName === normCode ||
                 c.normalizedName === normToken ||
                 (normCode && normCode.length > 3 && c.normalizedName.includes(normCode)) ||
                 (normToken && normToken.length > 3 && c.normalizedName.includes(normToken))
        );
        if (nameMatch) {
            return { slug: nameMatch.code, name: nameMatch.name };
        }

        // 4. Clean fallback for non-country channels
        return {
            slug: rawCode.replace(/[^a-z0-9]/g, '-'),
            name: channel.code.charAt(0).toUpperCase() + channel.code.slice(1),
        };
    }

    @Query()
    async availableMarkets(@Ctx() ctx: RequestContext) {
        const [channels, countries] = await Promise.all([
            this.connection.getRepository(ctx, Channel).find({
                where: {},
                order: { id: 'ASC' },
                relations: ['defaultShippingZone', 'defaultShippingZone.members'],
            }),
            this.getCountries(ctx),
        ]);

        const result = [];
        const seenSlugs = new Set<string>();

        // Storefront Global Market (Approach 1: dedicated global channel, with fallback to defaultChannel)
        const globalChannel = channels.find(
            c => c.code === 'global' || c.token === 'global'
        );
        const defaultChannel = channels.find(
            c => c.code === '__default_channel__' || c.token === '__default_channel__'
        );

        const primaryGlobal = globalChannel || defaultChannel;
        if (primaryGlobal) {
            seenSlugs.add('global');
            result.push({
                id: primaryGlobal.id,
                code: 'global',
                token: primaryGlobal.token === '__default_channel__' ? '' : primaryGlobal.token,
                name: 'Global',
                currencyCode: primaryGlobal.defaultCurrencyCode,
                availableCurrencyCodes: primaryGlobal.availableCurrencyCodes ?? [primaryGlobal.defaultCurrencyCode],
                defaultLanguageCode: primaryGlobal.defaultLanguageCode,
                availableLanguageCodes: primaryGlobal.availableLanguageCodes ?? [primaryGlobal.defaultLanguageCode],
                pricesIncludeTax: primaryGlobal.pricesIncludeTax,
            });
        }

        for (const c of channels) {
            if (c.code === '__default_channel__' || c.token === '__default_channel__') {
                continue;
            }
            if (c.code === 'global' || c.token === 'global') {
                continue;
            }

            const meta = this.resolveMarket(c, countries);
            if (seenSlugs.has(meta.slug)) continue;
            seenSlugs.add(meta.slug);

            result.push({
                id: c.id,
                code: meta.slug,
                token: c.token,
                name: meta.name,
                currencyCode: c.defaultCurrencyCode,
                availableCurrencyCodes: c.availableCurrencyCodes ?? [c.defaultCurrencyCode],
                defaultLanguageCode: c.defaultLanguageCode,
                availableLanguageCodes: c.availableLanguageCodes ?? [c.defaultLanguageCode],
                pricesIncludeTax: c.pricesIncludeTax,
            });
        }

        return result;
    }
}

