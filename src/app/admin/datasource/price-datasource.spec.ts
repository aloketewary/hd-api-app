import { ProductService } from '../service/product.service';
import { PriceDatasource } from './price-datasource';
describe('PriceDatasource', () => {
  it('should create an instance', () => {
    const productService = jasmine.createSpyObj<ProductService>('ProductService', ['getPageableProductList']);
    expect(new PriceDatasource(productService)).toBeTruthy();
  });
});
