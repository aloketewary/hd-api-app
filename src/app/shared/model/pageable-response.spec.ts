import { PageableResponse } from './pageable-response';
describe('PageableResponse', () => {
  it('should create an instance', () => {
    const response: PageableResponse<string> = {
      content: [],
      empty: true,
      first: true,
      last: true,
      numberOfElements: 0,
      pageable: {
        offset: 0,
        pageNumber: 0,
        pageSize: 10,
        paged: true,
        sort: { sorted: false, unsorted: true, empty: true },
        unpaged: false
      },
      size: 10,
      sort: { sorted: false, unsorted: true, empty: true },
      totalElements: 0,
      totalPages: 0
    };
    expect(response).toBeTruthy();
  });
});
