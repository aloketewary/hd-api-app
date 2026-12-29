import { TestBed } from '@angular/core/testing';
import { AuthService } from '../../../core/auth/auth.service';
import { SupabaseService } from '../../../core/supabase.service';
import { ProductsService, SaveVariantRequest } from './products.service';

describe('ProductsService', () => {
  let service: ProductsService;
  let supabaseSpy: jasmine.SpyObj<SupabaseService>;
  let permissions: string[];

  const listRow = {
    id: 'v1', product_id: 'p1', product_name: 'Hex bolt', local_name: 'Bolt', code: 'HB-8', variant_name: 'M8',
    unit_id: 'u-pc', unit_symbol: 'pc', stock: 10, wholesale_price: 3, selling_price: 4, on_sale: false,
    sale_price: 0, is_active: true, total_count: 2
  };
  const secondRow = { ...listRow, id: 'v2', variant_name: 'M10' };

  beforeEach(() => {
    permissions = ['products.view', 'products.manage'];
    supabaseSpy = jasmine.createSpyObj<SupabaseService>('SupabaseService', ['rpc']);
    TestBed.configureTestingModule({
      providers: [
        { provide: SupabaseService, useValue: supabaseSpy },
        { provide: AuthService, useValue: { can: (permission: string) => permissions.includes(permission) } }
      ]
    });
    service = TestBed.inject(ProductsService);
  });

  it('lists without reading cost when the user does not hold products.cost.view', async () => {
    supabaseSpy.rpc.and.returnValue(Promise.resolve({ data: [listRow, secondRow], error: null }) as any);
    const page = await service.list('', 25, 0);
    expect(supabaseSpy.rpc).toHaveBeenCalledOnceWith('list_variants', { p_search: '', p_limit: 25, p_offset: 0 });
    expect(page.rows.map(row => row.buyPrice)).toEqual([null, null]);
    expect(page.total).toBe(2);
  });

  it('reads cost through get_variant_costs and merges it by variant for a user who holds products.cost.view', async () => {
    permissions = ['products.view', 'products.cost.view'];
    supabaseSpy.rpc.and.callFake((fn: string) => Promise.resolve(fn === 'list_variants'
      ? { data: [listRow, secondRow], error: null }
      : { data: [{ variant_id: 'v2', buy_price: 12.5 }, { variant_id: 'v1', buy_price: 40 }], error: null }) as any);
    const page = await service.list('', 25, 0);
    expect(supabaseSpy.rpc).toHaveBeenCalledWith('get_variant_costs', { p_variant_ids: ['v1', 'v2'] });
    expect(page.rows.map(row => [row.id, row.buyPrice])).toEqual([['v1', 40], ['v2', 12.5]]);
  });

  it('makes no cost call for an empty page', async () => {
    permissions = ['products.view', 'products.cost.view'];
    supabaseSpy.rpc.and.returnValue(Promise.resolve({ data: [], error: null }) as any);
    const page = await service.list('', 25, 0);
    expect(supabaseSpy.rpc).toHaveBeenCalledTimes(1);
    expect(page.rows).toEqual([]);
    expect(page.total).toBe(0);
  });

  it('throws when the cost read is refused', async () => {
    permissions = ['products.view', 'products.cost.view'];
    supabaseSpy.rpc.and.callFake((fn: string) => Promise.resolve(fn === 'list_variants'
      ? { data: [listRow], error: null }
      : { data: null, error: { code: '42501', message: 'You are not allowed to see cost prices.' } }) as any);
    await expectAsync(service.list('', 25, 0)).toBeRejected();
  });

  it('saves the buy price it is given', async () => {
    supabaseSpy.rpc.and.returnValue(Promise.resolve({ data: null, error: null }) as any);
    const request: SaveVariantRequest = {
      variantId: 'v1', productName: 'Hex bolt', localName: 'Bolt', code: 'HB-8', variantName: 'M8', unitId: 'u-pc',
      stock: 10, buyPrice: 12, wholesalePrice: 3, sellingPrice: 4, onSale: false, salePrice: 0, isActive: true
    };
    await service.save(request);
    expect(supabaseSpy.rpc).toHaveBeenCalledWith('save_variant', jasmine.objectContaining({ p_variant_id: 'v1', p_buy_price: 12 }));
  });
});
