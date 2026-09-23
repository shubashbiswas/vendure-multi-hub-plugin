import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { api } from '@vendure/dashboard';
import {
    Warehouse,
    Truck,
    Boxes,
    Layers,
    Globe,
    Plus,
    RefreshCw,
    AlertCircle,
    CheckCircle2,
    Edit3,
    Trash2,
    X,
    Search,
    Filter,
    ShieldCheck,
    Calculator,
    Package,
    ArrowRight,
    MapPin,
    ExternalLink,
    Clock,
} from 'lucide-react';

interface StockLocationItem {
    id: string;
    createdAt?: string;
    updatedAt?: string;
    name: string;
    description?: string;
    customFields?: {
        hubCode?: string;
        countryCode?: string;
        domesticCarrier?: string;
        crossBorderCarrier?: string;
        standardTransitDays?: number;
    };
}

interface ProductItem {
    id: string;
    name: string;
    slug: string;
    originHub: string;
    preview?: string;
    variantsCount: number;
    totalStockOnHand: number;
    totalStockAllocated: number;
}

interface ShippingMethodItem {
    id: string;
    code: string;
    name: string;
    description?: string;
    checkerCode?: string;
    calculatorCode?: string;
    domesticRate?: number;
    internationalRatePerHub?: number;
}

interface OrderAuditItem {
    id: string;
    code: string;
    state: string;
    orderPlacedAt?: string;
    totalWithTax: number;
    currencyCode: string;
    destinationCountry: string;
    hubs: string[];
    isMultiHub: boolean;
    recipientKycId?: string;
    itemCount: number;
    shippingFee?: number;
}

interface ChannelItem {
    id: string;
    code: string;
    token: string;
    defaultCurrencyCode?: string;
}

const GET_LOCATIONS_QUERY = `
    query GetHubStockLocations {
        stockLocations {
            items {
                id
                createdAt
                updatedAt
                name
                description
                customFields {
                    hubCode
                    countryCode
                    domesticCarrier
                    crossBorderCarrier
                    standardTransitDays
                }
            }
        }
    }
`;

const GET_CHANNELS_QUERY = `
    query GetHubChannels {
        channels {
            items {
                id
                code
                token
                defaultCurrencyCode
            }
        }
    }
`;

const GET_SHIPPING_METHODS_QUERY = `
    query GetHubShippingMethods {
        shippingMethods {
            items {
                id
                code
                name
                description
                checker {
                    code
                }
                calculator {
                    code
                    args {
                        name
                        value
                    }
                }
            }
        }
    }
`;

const GET_PRODUCTS_QUERY = `
    query GetHubProducts($options: ProductListOptions) {
        products(options: $options) {
            totalItems
            items {
                id
                name
                slug
                featuredAsset {
                    preview
                }
                customFields {
                    originHub
                }
                variants {
                    id
                    name
                    sku
                    stockOnHand
                    stockAllocated
                }
            }
        }
    }
`;

const GET_ORDERS_QUERY = `
    query GetHubOrders($options: OrderListOptions) {
        orders(options: $options) {
            totalItems
            items {
                id
                code
                state
                orderPlacedAt
                totalWithTax
                currencyCode
                shippingAddress {
                    countryCode
                }
                shippingLines {
                    priceWithTax
                    shippingMethod {
                        name
                        code
                    }
                }
                lines {
                    id
                    quantity
                    productVariant {
                        product {
                            customFields {
                                originHub
                            }
                        }
                    }
                }
                customFields {
                    isMultiHubOrder
                    recipientKycId
                }
            }
        }
    }
`;

const CREATE_STOCK_LOCATION_MUTATION = `
    mutation CreateHubLocation($input: CreateStockLocationInput!) {
        createStockLocation(input: $input) {
            id
            name
            description
        }
    }
`;

const UPDATE_STOCK_LOCATION_MUTATION = `
    mutation UpdateHubLocation($input: UpdateStockLocationInput!) {
        updateStockLocation(input: $input) {
            id
            name
            description
        }
    }
`;

const DELETE_STOCK_LOCATION_MUTATION = `
    mutation DeleteHubLocation($input: DeleteStockLocationInput!) {
        deleteStockLocation(input: $input) {
            result
            message
        }
    }
`;

const UPDATE_PRODUCT_HUB_MUTATION = `
    mutation UpdateProductOriginHub($input: UpdateProductInput!) {
        updateProduct(input: $input) {
            id
            name
            customFields {
                originHub
            }
        }
    }
`;

export function HubControlPage() {
    const [activeTab, setActiveTab] = useState<'locations' | 'inventory' | 'shipping' | 'orders'>('locations');
    const [locations, setLocations] = useState<StockLocationItem[]>([]);
    const [products, setProducts] = useState<ProductItem[]>([]);
    const [shippingMethods, setShippingMethods] = useState<ShippingMethodItem[]>([]);
    const [orders, setOrders] = useState<OrderAuditItem[]>([]);
    const [channels, setChannels] = useState<ChannelItem[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [successMessage, setSuccessMessage] = useState<string | null>(null);

    // Filters
    const [productSearch, setProductSearch] = useState('');
    const [productHubFilter, setProductHubFilter] = useState('ALL');
    const [orderSearch, setOrderSearch] = useState('');

    // Modals
    const [isLocationModalOpen, setIsLocationModalOpen] = useState(false);
    const [editingLocation, setEditingLocation] = useState<StockLocationItem | null>(null);
    const [locationFormName, setLocationFormName] = useState('');
    const [locationFormDesc, setLocationFormDesc] = useState('');
    const [isProductAssignOpen, setIsProductAssignOpen] = useState(false);
    const [assigningProduct, setAssigningProduct] = useState<ProductItem | null>(null);
    const [selectedOriginHub, setSelectedOriginHub] = useState('BD_HUB');
    const [submitting, setSubmitting] = useState(false);

    // Shipping Simulator
    const [simDestCountry, setSimDestCountry] = useState('BD');
    const [simSelectedHubs, setSimSelectedHubs] = useState<string[]>(['BD_HUB']);

    const executeGql = async (query: string, variables?: any) => {
        if (api && typeof (api as any).query === 'function' && !query.trim().startsWith('mutation')) {
            return (api as any).query(query, variables);
        }
        if (api && typeof (api as any).mutate === 'function' && query.trim().startsWith('mutation')) {
            return (api as any).mutate(query, variables);
        }
        const res = await fetch('/admin-api', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            credentials: 'include',
            body: JSON.stringify({ query, variables }),
        });
        const json = await res.json();
        if (json.errors?.length) {
            throw new Error(json.errors[0].message);
        }
        return json.data;
    };

    const loadData = useCallback(async () => {
        setLoading(true);
        setError(null);
        try {
            const [locData, channelData, shipData, prodData, orderData] = await Promise.all([
                executeGql(GET_LOCATIONS_QUERY).catch(() => ({ stockLocations: { items: [] } })),
                executeGql(GET_CHANNELS_QUERY).catch(() => ({ channels: { items: [] } })),
                executeGql(GET_SHIPPING_METHODS_QUERY).catch(() => ({ shippingMethods: { items: [] } })),
                executeGql(GET_PRODUCTS_QUERY, { options: { take: 50 } }).catch(() => ({ products: { items: [] } })),
                executeGql(GET_ORDERS_QUERY, { options: { take: 25 } }).catch(() => ({ orders: { items: [] } })),
            ]);

            // Process Stock Locations
            if (locData?.stockLocations?.items) {
                setLocations(locData.stockLocations.items);
            }

            // Process Channels
            if (channelData?.channels?.items) {
                setChannels(channelData.channels.items);
            }

            // Process Shipping Methods
            if (shipData?.shippingMethods?.items) {
                const parsedMethods: ShippingMethodItem[] = shipData.shippingMethods.items.map((m: any) => {
                    let domesticRate = 120;
                    let internationalRatePerHub = 2500;
                    if (m.calculator?.args) {
                        for (const arg of m.calculator.args) {
                            if (arg.name === 'domesticRate') domesticRate = Number(arg.value);
                            if (arg.name === 'internationalRatePerHub') internationalRatePerHub = Number(arg.value);
                        }
                    }
                    return {
                        id: m.id,
                        code: m.code,
                        name: m.name,
                        description: m.description,
                        checkerCode: m.checker?.code,
                        calculatorCode: m.calculator?.code,
                        domesticRate,
                        internationalRatePerHub,
                    };
                });
                setShippingMethods(parsedMethods);
            }

            // Process Products
            if (prodData?.products?.items) {
                const mappedProducts: ProductItem[] = prodData.products.items.map((p: any) => {
                    const variants = p.variants || [];
                    const stockOnHand = variants.reduce((sum: number, v: any) => sum + (v.stockOnHand || 0), 0);
                    const stockAllocated = variants.reduce((sum: number, v: any) => sum + (v.stockAllocated || 0), 0);
                    return {
                        id: p.id,
                        name: p.name,
                        slug: p.slug,
                        originHub: p.customFields?.originHub || '',
                        preview: p.featuredAsset?.preview,
                        variantsCount: variants.length,
                        totalStockOnHand: stockOnHand,
                        totalStockAllocated: stockAllocated,
                    };
                });
                setProducts(mappedProducts);
            }

            // Process Orders
            if (orderData?.orders?.items) {
                const mappedOrders: OrderAuditItem[] = orderData.orders.items.map((o: any) => {
                    const hubsSet = new Set<string>();
                    for (const line of o.lines || []) {
                        const hub = line.productVariant?.product?.customFields?.originHub;
                        if (hub) hubsSet.add(hub);
                    }
                    const hubs = Array.from(hubsSet);
                    const shippingFee = o.shippingLines?.[0]?.priceWithTax;
                    return {
                        id: o.id,
                        code: o.code,
                        state: o.state,
                        orderPlacedAt: o.orderPlacedAt,
                        totalWithTax: o.totalWithTax,
                        currencyCode: o.currencyCode,
                        destinationCountry: o.shippingAddress?.countryCode || 'N/A',
                        hubs,
                        isMultiHub: Boolean(o.customFields?.isMultiHubOrder || hubs.length > 1),
                        recipientKycId: o.customFields?.recipientKycId,
                        itemCount: (o.lines || []).reduce((sum: number, l: any) => sum + (l.quantity || 1), 0),
                        shippingFee,
                    };
                });
                setOrders(mappedOrders);
            }
        } catch (err: any) {
            setError(err?.message || 'Failed to load multi-hub data');
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        loadData();
    }, [loadData]);

    const showToast = (msg: string) => {
        setSuccessMessage(msg);
        setTimeout(() => setSuccessMessage(null), 4000);
    };

    // Location CRUD
    const handleSaveLocation = async (e: React.FormEvent) => {
        e.preventDefault();
        setSubmitting(true);
        setError(null);
        try {
            if (editingLocation) {
                await executeGql(UPDATE_STOCK_LOCATION_MUTATION, {
                    input: {
                        id: editingLocation.id,
                        name: locationFormName,
                        description: locationFormDesc,
                    },
                });
                showToast(`Hub '${locationFormName}' updated successfully`);
            } else {
                await executeGql(CREATE_STOCK_LOCATION_MUTATION, {
                    input: {
                        name: locationFormName,
                        description: locationFormDesc,
                    },
                });
                showToast(`Hub '${locationFormName}' created successfully`);
            }
            setIsLocationModalOpen(false);
            setEditingLocation(null);
            setLocationFormName('');
            setLocationFormDesc('');
            await loadData();
        } catch (err: any) {
            setError(err?.message || 'Failed to save location');
        } finally {
            setSubmitting(false);
        }
    };

    const handleDeleteLocation = async (loc: StockLocationItem) => {
        if (!window.confirm(`Are you sure you want to delete hub '${loc.name}'?`)) return;
        try {
            await executeGql(DELETE_STOCK_LOCATION_MUTATION, { input: { id: loc.id } });
            showToast(`Hub '${loc.name}' deleted`);
            await loadData();
        } catch (err: any) {
            setError(err?.message || 'Failed to delete hub location');
        }
    };

    // Product Hub Assignment
    const handleSaveProductHub = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!assigningProduct) return;
        setSubmitting(true);
        setError(null);
        try {
            await executeGql(UPDATE_PRODUCT_HUB_MUTATION, {
                input: {
                    id: assigningProduct.id,
                    customFields: {
                        originHub: selectedOriginHub,
                    },
                },
            });
            showToast(`Product '${assigningProduct.name}' assigned to ${selectedOriginHub}`);
            setIsProductAssignOpen(false);
            setAssigningProduct(null);
            await loadData();
        } catch (err: any) {
            setError(err?.message || 'Failed to update product hub');
        } finally {
            setSubmitting(false);
        }
    };

    // Filtered lists
    const filteredProducts = useMemo(() => {
        return products.filter(p => {
            const matchesSearch =
                p.name.toLowerCase().includes(productSearch.toLowerCase()) ||
                p.slug.toLowerCase().includes(productSearch.toLowerCase());
            const matchesHub =
                productHubFilter === 'ALL'
                    ? true
                    : productHubFilter === 'UNASSIGNED'
                    ? !p.originHub
                    : p.originHub.toUpperCase() === productHubFilter.toUpperCase();
            return matchesSearch && matchesHub;
        });
    }, [products, productSearch, productHubFilter]);

    const filteredOrders = useMemo(() => {
        return orders.filter(o => {
            return (
                o.code.toLowerCase().includes(orderSearch.toLowerCase()) ||
                o.destinationCountry.toLowerCase().includes(orderSearch.toLowerCase()) ||
                o.hubs.some(h => h.toLowerCase().includes(orderSearch.toLowerCase()))
            );
        });
    }, [orders, orderSearch]);

    // Metrics
    const totalStock = useMemo(() => products.reduce((acc, p) => acc + p.totalStockOnHand, 0), [products]);
    const assignedProductsCount = useMemo(() => products.filter(p => p.originHub).length, [products]);
    const splitOrdersCount = useMemo(() => orders.filter(o => o.isMultiHub).length, [orders]);

    // Simulator calculation
    const calculatedSimPrice = useMemo(() => {
        const dest = simDestCountry.toUpperCase();
        const hubs = simSelectedHubs;
        if (hubs.length === 0) return 0;
        const isDomestic =
            hubs.length === 1 &&
            (hubs[0] === dest || hubs[0].startsWith(`${dest}_`) || hubs[0].includes(dest));
        if (isDomestic) {
            return 120; // 120 BDT/INR
        }
        return 2500 * hubs.length; // $25 per hub
    }, [simDestCountry, simSelectedHubs]);

    return (
        <div style={{ padding: '24px', maxWidth: '1400px', margin: '0 auto', fontFamily: 'system-ui, -apple-system, sans-serif' }}>
            {/* Header */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '24px', flexWrap: 'wrap', gap: '16px' }}>
                <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                        <div style={{ background: 'linear-gradient(135deg, #2563eb, #7c3aed)', padding: '10px', borderRadius: '12px', color: '#fff' }}>
                            <Warehouse size={24} />
                        </div>
                        <div>
                            <h1 style={{ margin: 0, fontSize: '24px', fontWeight: '700', color: 'var(--color-text-primary, #111827)' }}>
                                Multi-Hub Fulfillment & Stock Locations
                            </h1>
                            <p style={{ margin: '4px 0 0', fontSize: '14px', color: 'var(--color-text-secondary, #6b7280)' }}>
                                Dual-hub warehouse routing, physical inventory dispatch, and split-shipment cross-border calculations.
                            </p>
                        </div>
                    </div>
                </div>
                <div style={{ display: 'flex', gap: '10px' }}>
                    <button
                        id="refresh-multi-hub-btn"
                        type="button"
                        onClick={loadData}
                        style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: '6px',
                            padding: '8px 14px',
                            borderRadius: '8px',
                            border: '1px solid #d1d5db',
                            background: '#fff',
                            color: '#374151',
                            fontSize: '14px',
                            fontWeight: '500',
                            cursor: 'pointer',
                        }}
                    >
                        <RefreshCw size={16} className={loading ? 'animate-spin' : ''} />
                        Refresh
                    </button>
                    <button
                        id="add-new-hub-btn"
                        type="button"
                        onClick={() => {
                            setEditingLocation(null);
                            setLocationFormName('');
                            setLocationFormDesc('');
                            setIsLocationModalOpen(true);
                        }}
                        style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: '6px',
                            padding: '8px 16px',
                            borderRadius: '8px',
                            border: 'none',
                            background: '#2563eb',
                            color: '#fff',
                            fontSize: '14px',
                            fontWeight: '600',
                            cursor: 'pointer',
                            boxShadow: '0 1px 3px rgba(0,0,0,0.1)',
                        }}
                    >
                        <Plus size={16} />
                        New Physical Hub
                    </button>
                </div>
            </div>

            {/* Notification Toast */}
            {successMessage && (
                <div style={{ padding: '12px 16px', borderRadius: '8px', background: '#ecfdf5', border: '1px solid #a7f3d0', color: '#065f46', marginBottom: '20px', display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <CheckCircle2 size={18} />
                    <span>{successMessage}</span>
                </div>
            )}
            {error && (
                <div style={{ padding: '12px 16px', borderRadius: '8px', background: '#fef2f2', border: '1px solid #fecaca', color: '#991b1b', marginBottom: '20px', display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <AlertCircle size={18} />
                    <span>{error}</span>
                </div>
            )}

            {/* KPI Cards */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '16px', marginBottom: '28px' }}>
                <div style={{ background: '#fff', padding: '20px', borderRadius: '12px', border: '1px solid #e5e7eb', boxShadow: '0 1px 3px rgba(0,0,0,0.05)' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                        <span style={{ fontSize: '13px', fontWeight: '600', color: '#6b7280', textTransform: 'uppercase' }}>Active Warehouses</span>
                        <div style={{ background: '#dbeafe', padding: '6px', borderRadius: '8px', color: '#2563eb' }}>
                            <Warehouse size={18} />
                        </div>
                    </div>
                    <div style={{ fontSize: '28px', fontWeight: '700', color: '#111827' }}>{locations.length}</div>
                    <div style={{ fontSize: '12px', color: '#059669', marginTop: '4px', fontWeight: '500' }}>
                        BD Hub (Narayanganj) & IN Hub (Varanasi)
                    </div>
                </div>

                <div style={{ background: '#fff', padding: '20px', borderRadius: '12px', border: '1px solid #e5e7eb', boxShadow: '0 1px 3px rgba(0,0,0,0.05)' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                        <span style={{ fontSize: '13px', fontWeight: '600', color: '#6b7280', textTransform: 'uppercase' }}>Physical Inventory</span>
                        <div style={{ background: '#e0e7ff', padding: '6px', borderRadius: '8px', color: '#4f46e5' }}>
                            <Boxes size={18} />
                        </div>
                    </div>
                    <div style={{ fontSize: '28px', fontWeight: '700', color: '#111827' }}>{totalStock.toLocaleString()} units</div>
                    <div style={{ fontSize: '12px', color: '#6b7280', marginTop: '4px' }}>
                        Across all stock locations
                    </div>
                </div>

                <div style={{ background: '#fff', padding: '20px', borderRadius: '12px', border: '1px solid #e5e7eb', boxShadow: '0 1px 3px rgba(0,0,0,0.05)' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                        <span style={{ fontSize: '13px', fontWeight: '600', color: '#6b7280', textTransform: 'uppercase' }}>Catalog Hub Mapping</span>
                        <div style={{ background: '#fef3c7', padding: '6px', borderRadius: '8px', color: '#d97706' }}>
                            <Layers size={18} />
                        </div>
                    </div>
                    <div style={{ fontSize: '28px', fontWeight: '700', color: '#111827' }}>
                        {assignedProductsCount} <span style={{ fontSize: '16px', color: '#6b7280', fontWeight: '400' }}>/ {products.length}</span>
                    </div>
                    <div style={{ fontSize: '12px', color: assignedProductsCount === products.length ? '#059669' : '#d97706', marginTop: '4px' }}>
                        {assignedProductsCount === products.length ? '100% of products assigned' : `${products.length - assignedProductsCount} products unassigned`}
                    </div>
                </div>

                <div style={{ background: '#fff', padding: '20px', borderRadius: '12px', border: '1px solid #e5e7eb', boxShadow: '0 1px 3px rgba(0,0,0,0.05)' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                        <span style={{ fontSize: '13px', fontWeight: '600', color: '#6b7280', textTransform: 'uppercase' }}>Split-Hub Parcels</span>
                        <div style={{ background: '#fee2e2', padding: '6px', borderRadius: '8px', color: '#dc2626' }}>
                            <Truck size={18} />
                        </div>
                    </div>
                    <div style={{ fontSize: '28px', fontWeight: '700', color: '#111827' }}>{splitOrdersCount}</div>
                    <div style={{ fontSize: '12px', color: '#6b7280', marginTop: '4px' }}>
                        Cross-border dual-dispatch orders
                    </div>
                </div>
            </div>

            {/* Navigation Tabs */}
            <div style={{ display: 'flex', borderBottom: '1px solid #e5e7eb', marginBottom: '24px', gap: '8px' }}>
                <button
                    id="tab-hub-locations"
                    type="button"
                    onClick={() => setActiveTab('locations')}
                    style={{
                        padding: '12px 18px',
                        borderBottom: activeTab === 'locations' ? '2px solid #2563eb' : '2px solid transparent',
                        color: activeTab === 'locations' ? '#2563eb' : '#6b7280',
                        fontWeight: activeTab === 'locations' ? '600' : '500',
                        background: 'none',
                        borderTop: 'none',
                        borderLeft: 'none',
                        borderRight: 'none',
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '8px',
                    }}
                >
                    <Warehouse size={18} />
                    Physical Hubs & Warehouses ({locations.length})
                </button>
                <button
                    id="tab-hub-inventory"
                    type="button"
                    onClick={() => setActiveTab('inventory')}
                    style={{
                        padding: '12px 18px',
                        borderBottom: activeTab === 'inventory' ? '2px solid #2563eb' : '2px solid transparent',
                        color: activeTab === 'inventory' ? '#2563eb' : '#6b7280',
                        fontWeight: activeTab === 'inventory' ? '600' : '500',
                        background: 'none',
                        borderTop: 'none',
                        borderLeft: 'none',
                        borderRight: 'none',
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '8px',
                    }}
                >
                    <Boxes size={18} />
                    Catalog & Origin Hubs ({products.length})
                </button>
                <button
                    id="tab-hub-shipping"
                    type="button"
                    onClick={() => setActiveTab('shipping')}
                    style={{
                        padding: '12px 18px',
                        borderBottom: activeTab === 'shipping' ? '2px solid #2563eb' : '2px solid transparent',
                        color: activeTab === 'shipping' ? '#2563eb' : '#6b7280',
                        fontWeight: activeTab === 'shipping' ? '600' : '500',
                        background: 'none',
                        borderTop: 'none',
                        borderLeft: 'none',
                        borderRight: 'none',
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '8px',
                    }}
                >
                    <Calculator size={18} />
                    Split-Shipping Matrix & Simulator
                </button>
                <button
                    id="tab-hub-orders"
                    type="button"
                    onClick={() => setActiveTab('orders')}
                    style={{
                        padding: '12px 18px',
                        borderBottom: activeTab === 'orders' ? '2px solid #2563eb' : '2px solid transparent',
                        color: activeTab === 'orders' ? '#2563eb' : '#6b7280',
                        fontWeight: activeTab === 'orders' ? '600' : '500',
                        background: 'none',
                        borderTop: 'none',
                        borderLeft: 'none',
                        borderRight: 'none',
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '8px',
                    }}
                >
                    <Truck size={18} />
                    Split-Order Auditor ({orders.length})
                </button>
            </div>

            {/* Tab 1: Locations */}
            {activeTab === 'locations' && (
                <div>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(360px, 1fr))', gap: '20px' }}>
                        {locations.map(loc => {
                            const isBD = loc.name.toLowerCase().includes('bangladesh') || loc.name.toLowerCase().includes('bd');
                            const isIN = loc.name.toLowerCase().includes('india') || loc.name.toLowerCase().includes('in');
                            const code = isBD ? 'BD_HUB' : isIN ? 'IN_HUB' : 'GLOBAL_HUB';
                            const courier = isBD ? 'Pathao Logistics (Domestic)' : isIN ? 'Delhivery Logistics (Domestic)' : 'DHL Express (Global)';
                            const currency = isBD ? 'BDT (৳)' : isIN ? 'INR (₹)' : 'USD ($)';

                            return (
                                <div
                                    key={loc.id}
                                    style={{
                                        background: '#fff',
                                        borderRadius: '12px',
                                        border: '1px solid #e5e7eb',
                                        padding: '24px',
                                        boxShadow: '0 1px 3px rgba(0,0,0,0.05)',
                                        display: 'flex',
                                        flexDirection: 'column',
                                        justifyContent: 'space-between',
                                    }}
                                >
                                    <div>
                                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
                                            <span style={{
                                                padding: '4px 10px',
                                                borderRadius: '20px',
                                                fontSize: '12px',
                                                fontWeight: '700',
                                                background: isBD ? '#ecfdf5' : isIN ? '#fff7ed' : '#eff6ff',
                                                color: isBD ? '#047857' : isIN ? '#c2410c' : '#1d4ed8',
                                                border: `1px solid ${isBD ? '#a7f3d0' : isIN ? '#fed7aa' : '#bfdbfe'}`,
                                            }}>
                                                {code}
                                            </span>
                                            <div style={{ display: 'flex', gap: '6px' }}>
                                                <button
                                                    type="button"
                                                    title="Edit Location"
                                                    onClick={() => {
                                                        setEditingLocation(loc);
                                                        setLocationFormName(loc.name);
                                                        setLocationFormDesc(loc.description || '');
                                                        setIsLocationModalOpen(true);
                                                    }}
                                                    style={{ border: 'none', background: '#f3f4f6', padding: '6px', borderRadius: '6px', cursor: 'pointer', color: '#4b5563' }}
                                                >
                                                    <Edit3 size={15} />
                                                </button>
                                                <button
                                                    type="button"
                                                    title="Delete Location"
                                                    onClick={() => handleDeleteLocation(loc)}
                                                    style={{ border: 'none', background: '#fee2e2', padding: '6px', borderRadius: '6px', cursor: 'pointer', color: '#dc2626' }}
                                                >
                                                    <Trash2 size={15} />
                                                </button>
                                            </div>
                                        </div>

                                        <h3 style={{ margin: '0 0 6px', fontSize: '18px', fontWeight: '700', color: '#111827' }}>
                                            {loc.name}
                                        </h3>
                                        <p style={{ margin: '0 0 16px', fontSize: '13px', color: '#6b7280', minHeight: '38px' }}>
                                            {loc.description || 'Primary physical dispatch warehouse center'}
                                        </p>

                                        <div style={{ background: '#f9fafb', borderRadius: '8px', padding: '12px', display: 'flex', flexDirection: 'column', gap: '8px', fontSize: '13px' }}>
                                            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                                                <span style={{ color: '#6b7280' }}>Domestic Logistics:</span>
                                                <span style={{ fontWeight: '600', color: '#111827' }}>{courier}</span>
                                            </div>
                                            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                                                <span style={{ color: '#6b7280' }}>Base Currency:</span>
                                                <span style={{ fontWeight: '600', color: '#111827' }}>{currency}</span>
                                            </div>
                                            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                                                <span style={{ color: '#6b7280' }}>Assigned Products:</span>
                                                <span style={{ fontWeight: '600', color: '#2563eb' }}>
                                                    {products.filter(p => p.originHub.toUpperCase() === code).length} products
                                                </span>
                                            </div>
                                        </div>
                                    </div>

                                    <div style={{ marginTop: '20px', paddingTop: '14px', borderTop: '1px solid #f3f4f6', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', color: '#059669', fontSize: '12px', fontWeight: '600' }}>
                                            <ShieldCheck size={14} />
                                            Active Stock Location Strategy
                                        </div>
                                        <span style={{ fontSize: '11px', color: '#9ca3af' }}>ID: {loc.id}</span>
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                </div>
            )}

            {/* Tab 2: Catalog & Inventory Allocation */}
            {activeTab === 'inventory' && (
                <div style={{ background: '#fff', borderRadius: '12px', border: '1px solid #e5e7eb', padding: '20px', boxShadow: '0 1px 3px rgba(0,0,0,0.05)' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px', flexWrap: 'wrap', gap: '12px' }}>
                        <div style={{ display: 'flex', gap: '12px', alignItems: 'center', flexWrap: 'wrap' }}>
                            <div style={{ position: 'relative', minWidth: '280px' }}>
                                <Search size={16} style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)', color: '#9ca3af' }} />
                                <input
                                    id="product-search-input"
                                    type="text"
                                    placeholder="Search products or slugs..."
                                    value={productSearch}
                                    onChange={e => setProductSearch(e.target.value)}
                                    style={{
                                        padding: '8px 12px 8px 36px',
                                        borderRadius: '8px',
                                        border: '1px solid #d1d5db',
                                        fontSize: '14px',
                                        width: '100%',
                                    }}
                                />
                            </div>

                            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                                <Filter size={16} style={{ color: '#6b7280' }} />
                                <select
                                    id="product-hub-filter-select"
                                    value={productHubFilter}
                                    onChange={e => setProductHubFilter(e.target.value)}
                                    style={{ padding: '8px 12px', borderRadius: '8px', border: '1px solid #d1d5db', fontSize: '14px', background: '#fff' }}
                                >
                                    <option value="ALL">All Hubs</option>
                                    <option value="BD_HUB">Bangladesh Hub (BD_HUB)</option>
                                    <option value="IN_HUB">India Hub (IN_HUB)</option>
                                    <option value="UNASSIGNED">Unassigned</option>
                                </select>
                            </div>
                        </div>

                        <div style={{ fontSize: '13px', color: '#6b7280' }}>
                            Showing <strong>{filteredProducts.length}</strong> of {products.length} items
                        </div>
                    </div>

                    <div style={{ overflowX: 'auto' }}>
                        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '14px', textAlign: 'left' }}>
                            <thead>
                                <tr style={{ borderBottom: '2px solid #e5e7eb', color: '#4b5563', fontSize: '12px', textTransform: 'uppercase' }}>
                                    <th style={{ padding: '12px 16px' }}>Product</th>
                                    <th style={{ padding: '12px 16px' }}>Origin Supply Hub</th>
                                    <th style={{ padding: '12px 16px' }}>Variants</th>
                                    <th style={{ padding: '12px 16px' }}>Stock On Hand</th>
                                    <th style={{ padding: '12px 16px' }}>Allocated</th>
                                    <th style={{ padding: '12px 16px', textAlign: 'right' }}>Actions</th>
                                </tr>
                            </thead>
                            <tbody>
                                {filteredProducts.map(p => {
                                    const isBD = p.originHub === 'BD_HUB';
                                    const isIN = p.originHub === 'IN_HUB';
                                    return (
                                        <tr key={p.id} style={{ borderBottom: '1px solid #f3f4f6' }}>
                                            <td style={{ padding: '14px 16px' }}>
                                                <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                                                    {p.preview ? (
                                                        <img src={p.preview} alt="" style={{ width: '38px', height: '38px', borderRadius: '6px', objectFit: 'cover' }} />
                                                    ) : (
                                                        <div style={{ width: '38px', height: '38px', borderRadius: '6px', background: '#f3f4f6', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                                                            <Package size={18} color="#9ca3af" />
                                                        </div>
                                                    )}
                                                    <div>
                                                        <div style={{ fontWeight: '600', color: '#111827' }}>{p.name}</div>
                                                        <div style={{ fontSize: '12px', color: '#6b7280' }}>/{p.slug}</div>
                                                    </div>
                                                </div>
                                            </td>
                                            <td style={{ padding: '14px 16px' }}>
                                                {p.originHub ? (
                                                    <span style={{
                                                        display: 'inline-flex',
                                                        alignItems: 'center',
                                                        gap: '4px',
                                                        padding: '4px 10px',
                                                        borderRadius: '12px',
                                                        fontSize: '12px',
                                                        fontWeight: '600',
                                                        background: isBD ? '#ecfdf5' : isIN ? '#fff7ed' : '#eff6ff',
                                                        color: isBD ? '#047857' : isIN ? '#c2410c' : '#1d4ed8',
                                                        border: `1px solid ${isBD ? '#a7f3d0' : isIN ? '#fed7aa' : '#bfdbfe'}`,
                                                    }}>
                                                        <MapPin size={12} />
                                                        {p.originHub}
                                                    </span>
                                                ) : (
                                                    <span style={{ padding: '4px 10px', borderRadius: '12px', fontSize: '12px', background: '#fef2f2', color: '#991b1b', border: '1px solid #fecaca', fontWeight: '500' }}>
                                                        Unassigned
                                                    </span>
                                                )}
                                            </td>
                                            <td style={{ padding: '14px 16px', color: '#4b5563' }}>{p.variantsCount} variants</td>
                                            <td style={{ padding: '14px 16px', fontWeight: '600', color: '#111827' }}>{p.totalStockOnHand}</td>
                                            <td style={{ padding: '14px 16px', color: '#6b7280' }}>{p.totalStockAllocated}</td>
                                            <td style={{ padding: '14px 16px', textAlign: 'right' }}>
                                                <button
                                                    type="button"
                                                    onClick={() => {
                                                        setAssigningProduct(p);
                                                        setSelectedOriginHub(p.originHub || 'BD_HUB');
                                                        setIsProductAssignOpen(true);
                                                    }}
                                                    style={{
                                                        padding: '6px 12px',
                                                        borderRadius: '6px',
                                                        border: '1px solid #d1d5db',
                                                        background: '#fff',
                                                        fontSize: '12px',
                                                        fontWeight: '500',
                                                        cursor: 'pointer',
                                                        color: '#2563eb',
                                                    }}
                                                >
                                                    Reassign Hub
                                                </button>
                                            </td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    </div>
                </div>
            )}

            {/* Tab 3: Split-Shipping Matrix & Simulator */}
            {activeTab === 'shipping' && (
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(420px, 1fr))', gap: '24px' }}>
                    {/* Architecture Rules */}
                    <div style={{ background: '#fff', borderRadius: '12px', border: '1px solid #e5e7eb', padding: '24px', boxShadow: '0 1px 3px rgba(0,0,0,0.05)' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '16px' }}>
                            <div style={{ background: '#dbeafe', padding: '8px', borderRadius: '8px', color: '#2563eb' }}>
                                <Calculator size={20} />
                            </div>
                            <h3 style={{ margin: 0, fontSize: '18px', fontWeight: '700', color: '#111827' }}>
                                Multi-Hub Split-Shipping Model
                            </h3>
                        </div>

                        <p style={{ fontSize: '14px', color: '#4b5563', lineHeight: 1.5, marginBottom: '20px' }}>
                            Suisuto applies automatic fulfillment routing and split-hub delivery pricing based on where items physically reside:
                        </p>

                        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                            <div style={{ border: '1px solid #e5e7eb', borderRadius: '8px', padding: '16px', background: '#f9fafb' }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontWeight: '600', color: '#047857', marginBottom: '6px' }}>
                                    <CheckCircle2 size={16} />
                                    1. Single-Hub Domestic Orders
                                </div>
                                <div style={{ fontSize: '13px', color: '#4b5563' }}>
                                    If destination matches origin (e.g. Bangladesh order with all BD_HUB items, or India order with IN_HUB items), customer pays flat domestic fee:
                                    <div style={{ marginTop: '6px', fontWeight: '700', color: '#111827' }}>
                                        Domestic Rate: 120 minor units (৳120 BDT / ₹120 INR)
                                    </div>
                                    <div style={{ fontSize: '12px', color: '#6b7280', marginTop: '4px' }}>Carriers: Pathao (BD) / Delhivery (IN)</div>
                                </div>
                            </div>

                            <div style={{ border: '1px solid #e5e7eb', borderRadius: '8px', padding: '16px', background: '#f9fafb' }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontWeight: '600', color: '#1d4ed8', marginBottom: '6px' }}>
                                    <Globe size={16} />
                                    2. Cross-Border / Split-Hub Orders
                                </div>
                                <div style={{ fontSize: '13px', color: '#4b5563' }}>
                                    If items ship across borders or originate from multiple physical warehouses, rate is charged <strong>per originating supply hub</strong>:
                                    <div style={{ marginTop: '6px', fontWeight: '700', color: '#111827' }}>
                                        Rate = internationalRatePerHub (2,500 minor units = $25.00) × hubCount
                                    </div>
                                    <div style={{ fontSize: '12px', color: '#6b7280', marginTop: '4px' }}>Carrier: DHL Express (Split AWB Generated per Hub)</div>
                                </div>
                            </div>
                        </div>
                    </div>

                    {/* Interactive Shipping Simulator */}
                    <div style={{ background: '#fff', borderRadius: '12px', border: '1px solid #e5e7eb', padding: '24px', boxShadow: '0 1px 3px rgba(0,0,0,0.05)' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '16px' }}>
                            <div style={{ background: '#e0e7ff', padding: '8px', borderRadius: '8px', color: '#4f46e5' }}>
                                <Truck size={20} />
                            </div>
                            <h3 style={{ margin: 0, fontSize: '18px', fontWeight: '700', color: '#111827' }}>
                                Live Shipping Calculator Simulator
                            </h3>
                        </div>

                        <p style={{ fontSize: '14px', color: '#6b7280', marginBottom: '20px' }}>
                            Simulate how the backend calculator prices orders based on customer address and item origin hubs:
                        </p>

                        <div style={{ marginBottom: '16px' }}>
                            <label style={{ display: 'block', fontSize: '13px', fontWeight: '600', color: '#374151', marginBottom: '6px' }}>
                                Destination Country Code
                            </label>
                            <select
                                id="sim-dest-country-select"
                                value={simDestCountry}
                                onChange={e => setSimDestCountry(e.target.value)}
                                style={{ width: '100%', padding: '10px', borderRadius: '8px', border: '1px solid #d1d5db', fontSize: '14px' }}
                            >
                                <option value="BD">Bangladesh (BD)</option>
                                <option value="IN">India (IN)</option>
                                <option value="US">United States (US)</option>
                                <option value="GB">United Kingdom (GB)</option>
                                <option value="AE">United Arab Emirates (AE)</option>
                            </select>
                        </div>

                        <div style={{ marginBottom: '20px' }}>
                            <label style={{ display: 'block', fontSize: '13px', fontWeight: '600', color: '#374151', marginBottom: '8px' }}>
                                Products in Basket Originate From:
                            </label>
                            <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap' }}>
                                <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '13px', cursor: 'pointer' }}>
                                    <input
                                        type="checkbox"
                                        checked={simSelectedHubs.includes('BD_HUB')}
                                        onChange={e => {
                                            if (e.target.checked) setSimSelectedHubs([...simSelectedHubs, 'BD_HUB']);
                                            else setSimSelectedHubs(simSelectedHubs.filter(h => h !== 'BD_HUB'));
                                        }}
                                    />
                                    <span>BD_HUB (Narayanganj)</span>
                                </label>
                                <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '13px', cursor: 'pointer' }}>
                                    <input
                                        type="checkbox"
                                        checked={simSelectedHubs.includes('IN_HUB')}
                                        onChange={e => {
                                            if (e.target.checked) setSimSelectedHubs([...simSelectedHubs, 'IN_HUB']);
                                            else setSimSelectedHubs(simSelectedHubs.filter(h => h !== 'IN_HUB'));
                                        }}
                                    />
                                    <span>IN_HUB (Varanasi)</span>
                                </label>
                            </div>
                        </div>

                        {/* Calculation Output Box */}
                        <div style={{ background: '#f8fafc', borderRadius: '10px', border: '1px solid #e2e8f0', padding: '18px' }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
                                <span style={{ fontSize: '13px', color: '#64748b' }}>Routing Classification:</span>
                                <span style={{
                                    fontSize: '12px',
                                    fontWeight: '700',
                                    padding: '3px 8px',
                                    borderRadius: '12px',
                                    background: simSelectedHubs.length === 1 && simSelectedHubs[0].startsWith(simDestCountry) ? '#ecfdf5' : '#eff6ff',
                                    color: simSelectedHubs.length === 1 && simSelectedHubs[0].startsWith(simDestCountry) ? '#047857' : '#1d4ed8',
                                }}>
                                    {simSelectedHubs.length === 1 && simSelectedHubs[0].startsWith(simDestCountry)
                                        ? 'Domestic Flat Route'
                                        : simSelectedHubs.length > 1
                                        ? 'Split Cross-Border Route (2 Parcels)'
                                        : 'International Single Parcel'}
                                </span>
                            </div>

                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingTop: '10px', borderTop: '1px solid #e2e8f0' }}>
                                <span style={{ fontSize: '15px', fontWeight: '600', color: '#1e293b' }}>Calculated Shipping Fee:</span>
                                <span style={{ fontSize: '22px', fontWeight: '800', color: '#2563eb' }}>
                                    {simSelectedHubs.length === 1 && simSelectedHubs[0].startsWith(simDestCountry)
                                        ? `${simDestCountry === 'BD' ? '৳' : '₹'}${calculatedSimPrice}`
                                        : `$${(calculatedSimPrice / 100).toFixed(2)} USD`}
                                </span>
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {/* Tab 4: Split-Order Auditor */}
            {activeTab === 'orders' && (
                <div style={{ background: '#fff', borderRadius: '12px', border: '1px solid #e5e7eb', padding: '20px', boxShadow: '0 1px 3px rgba(0,0,0,0.05)' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px', flexWrap: 'wrap', gap: '12px' }}>
                        <div style={{ position: 'relative', minWidth: '320px' }}>
                            <Search size={16} style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)', color: '#9ca3af' }} />
                            <input
                                id="order-audit-search-input"
                                type="text"
                                placeholder="Search order code, destination, or hub..."
                                value={orderSearch}
                                onChange={e => setOrderSearch(e.target.value)}
                                style={{
                                    padding: '8px 12px 8px 36px',
                                    borderRadius: '8px',
                                    border: '1px solid #d1d5db',
                                    fontSize: '14px',
                                    width: '100%',
                                }}
                            />
                        </div>

                        <div style={{ fontSize: '13px', color: '#6b7280' }}>
                            Showing <strong>{filteredOrders.length}</strong> orders
                        </div>
                    </div>

                    <div style={{ overflowX: 'auto' }}>
                        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '14px', textAlign: 'left' }}>
                            <thead>
                                <tr style={{ borderBottom: '2px solid #e5e7eb', color: '#4b5563', fontSize: '12px', textTransform: 'uppercase' }}>
                                    <th style={{ padding: '12px 16px' }}>Order Code</th>
                                    <th style={{ padding: '12px 16px' }}>Destination</th>
                                    <th style={{ padding: '12px 16px' }}>Origin Hub(s)</th>
                                    <th style={{ padding: '12px 16px' }}>Order Type</th>
                                    <th style={{ padding: '12px 16px' }}>Indian KYC ID</th>
                                    <th style={{ padding: '12px 16px' }}>Shipping Fee</th>
                                    <th style={{ padding: '12px 16px' }}>Total Amount</th>
                                </tr>
                            </thead>
                            <tbody>
                                {filteredOrders.length === 0 ? (
                                    <tr>
                                        <td colSpan={7} style={{ padding: '32px', textAlign: 'center', color: '#9ca3af' }}>
                                            No order records found matching filter.
                                        </td>
                                    </tr>
                                ) : (
                                    filteredOrders.map(o => (
                                        <tr key={o.id} style={{ borderBottom: '1px solid #f3f4f6' }}>
                                            <td style={{ padding: '14px 16px', fontWeight: '600', color: '#111827' }}>
                                                {o.code}
                                            </td>
                                            <td style={{ padding: '14px 16px' }}>
                                                <span style={{ fontWeight: '600', color: '#4b5563' }}>{o.destinationCountry}</span>
                                            </td>
                                            <td style={{ padding: '14px 16px' }}>
                                                <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap' }}>
                                                    {o.hubs.map(h => (
                                                        <span key={h} style={{
                                                            fontSize: '11px',
                                                            fontWeight: '600',
                                                            padding: '2px 8px',
                                                            borderRadius: '10px',
                                                            background: h === 'BD_HUB' ? '#ecfdf5' : '#fff7ed',
                                                            color: h === 'BD_HUB' ? '#047857' : '#c2410c',
                                                        }}>
                                                            {h}
                                                        </span>
                                                    ))}
                                                    {o.hubs.length === 0 && <span style={{ color: '#9ca3af', fontSize: '12px' }}>—</span>}
                                                </div>
                                            </td>
                                            <td style={{ padding: '14px 16px' }}>
                                                {o.isMultiHub ? (
                                                    <span style={{ padding: '4px 10px', borderRadius: '12px', fontSize: '12px', fontWeight: '700', background: '#fee2e2', color: '#dc2626', border: '1px solid #fecaca' }}>
                                                        Split Multi-Hub
                                                    </span>
                                                ) : (
                                                    <span style={{ padding: '4px 10px', borderRadius: '12px', fontSize: '12px', fontWeight: '500', background: '#f3f4f6', color: '#4b5563' }}>
                                                        Single Hub
                                                    </span>
                                                )}
                                            </td>
                                            <td style={{ padding: '14px 16px' }}>
                                                {o.recipientKycId ? (
                                                    <span style={{ fontSize: '12px', fontFamily: 'monospace', color: '#4f46e5', fontWeight: '600' }}>
                                                        {o.recipientKycId}
                                                    </span>
                                                ) : (
                                                    <span style={{ color: '#9ca3af', fontSize: '12px' }}>—</span>
                                                )}
                                            </td>
                                            <td style={{ padding: '14px 16px', color: '#4b5563' }}>
                                                {o.shippingFee !== undefined ? `${o.currencyCode} ${(o.shippingFee / 100).toFixed(2)}` : '—'}
                                            </td>
                                            <td style={{ padding: '14px 16px', fontWeight: '700', color: '#111827' }}>
                                                {o.currencyCode} {(o.totalWithTax / 100).toFixed(2)}
                                            </td>
                                        </tr>
                                    ))
                                )}
                            </tbody>
                        </table>
                    </div>
                </div>
            )}

            {/* Modal: Create/Edit Hub Location */}
            {isLocationModalOpen && (
                <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000, padding: '16px' }}>
                    <div style={{ background: '#fff', borderRadius: '12px', width: '100%', maxWidth: '480px', padding: '24px', boxShadow: '0 20px 25px -5px rgba(0,0,0,0.1)' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px' }}>
                            <h3 style={{ margin: 0, fontSize: '18px', fontWeight: '700', color: '#111827' }}>
                                {editingLocation ? 'Edit Stock Location Hub' : 'Add Physical Stock Location Hub'}
                            </h3>
                            <button
                                type="button"
                                onClick={() => setIsLocationModalOpen(false)}
                                style={{ border: 'none', background: 'none', cursor: 'pointer', color: '#9ca3af' }}
                            >
                                <X size={20} />
                            </button>
                        </div>

                        <form onSubmit={handleSaveLocation}>
                            <div style={{ marginBottom: '16px' }}>
                                <label style={{ display: 'block', fontSize: '13px', fontWeight: '600', color: '#374151', marginBottom: '6px' }}>
                                    Location / Warehouse Name *
                                </label>
                                <input
                                    id="hub-name-input"
                                    type="text"
                                    required
                                    placeholder="e.g. Bangladesh Hub, India Hub, UAE Hub"
                                    value={locationFormName}
                                    onChange={e => setLocationFormName(e.target.value)}
                                    style={{ width: '100%', padding: '10px', borderRadius: '8px', border: '1px solid #d1d5db', fontSize: '14px' }}
                                />
                            </div>

                            <div style={{ marginBottom: '24px' }}>
                                <label style={{ display: 'block', fontSize: '13px', fontWeight: '600', color: '#374151', marginBottom: '6px' }}>
                                    Dispatch Center Description
                                </label>
                                <textarea
                                    id="hub-desc-textarea"
                                    rows={3}
                                    placeholder="Physical address, artisan weaving clusters, and domestic courier dispatch center"
                                    value={locationFormDesc}
                                    onChange={e => setLocationFormDesc(e.target.value)}
                                    style={{ width: '100%', padding: '10px', borderRadius: '8px', border: '1px solid #d1d5db', fontSize: '14px', resize: 'vertical' }}
                                />
                            </div>

                            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
                                <button
                                    type="button"
                                    onClick={() => setIsLocationModalOpen(false)}
                                    style={{ padding: '8px 16px', borderRadius: '8px', border: '1px solid #d1d5db', background: '#fff', color: '#374151', cursor: 'pointer' }}
                                >
                                    Cancel
                                </button>
                                <button
                                    id="save-hub-location-btn"
                                    type="submit"
                                    disabled={submitting}
                                    style={{ padding: '8px 20px', borderRadius: '8px', border: 'none', background: '#2563eb', color: '#fff', fontWeight: '600', cursor: 'pointer' }}
                                >
                                    {submitting ? 'Saving...' : 'Save Hub'}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {/* Modal: Reassign Product Origin Hub */}
            {isProductAssignOpen && assigningProduct && (
                <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000, padding: '16px' }}>
                    <div style={{ background: '#fff', borderRadius: '12px', width: '100%', maxWidth: '440px', padding: '24px', boxShadow: '0 20px 25px -5px rgba(0,0,0,0.1)' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
                            <h3 style={{ margin: 0, fontSize: '18px', fontWeight: '700', color: '#111827' }}>
                                Assign Origin Supply Hub
                            </h3>
                            <button
                                type="button"
                                onClick={() => setIsProductAssignOpen(false)}
                                style={{ border: 'none', background: 'none', cursor: 'pointer', color: '#9ca3af' }}
                            >
                                <X size={20} />
                            </button>
                        </div>

                        <p style={{ fontSize: '13px', color: '#6b7280', margin: '0 0 16px' }}>
                            Product: <strong>{assigningProduct.name}</strong>
                        </p>

                        <form onSubmit={handleSaveProductHub}>
                            <div style={{ marginBottom: '20px' }}>
                                <label style={{ display: 'block', fontSize: '13px', fontWeight: '600', color: '#374151', marginBottom: '8px' }}>
                                    Select Origin Hub Identifier
                                </label>
                                <select
                                    id="origin-hub-select"
                                    value={selectedOriginHub}
                                    onChange={e => setSelectedOriginHub(e.target.value)}
                                    style={{ width: '100%', padding: '10px', borderRadius: '8px', border: '1px solid #d1d5db', fontSize: '14px', background: '#fff' }}
                                >
                                    <option value="BD_HUB">BD_HUB — Bangladesh Hub (Dhaka / Jamdani)</option>
                                    <option value="IN_HUB">IN_HUB — India Hub (Varanasi / Banarasi)</option>
                                    <option value="GLOBAL">GLOBAL — Global Shared Warehouse</option>
                                </select>
                            </div>

                            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
                                <button
                                    type="button"
                                    onClick={() => setIsProductAssignOpen(false)}
                                    style={{ padding: '8px 16px', borderRadius: '8px', border: '1px solid #d1d5db', background: '#fff', color: '#374151', cursor: 'pointer' }}
                                >
                                    Cancel
                                </button>
                                <button
                                    id="save-product-hub-btn"
                                    type="submit"
                                    disabled={submitting}
                                    style={{ padding: '8px 20px', borderRadius: '8px', border: 'none', background: '#2563eb', color: '#fff', fontWeight: '600', cursor: 'pointer' }}
                                >
                                    {submitting ? 'Saving...' : 'Update Origin Hub'}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}
        </div>
    );
}
