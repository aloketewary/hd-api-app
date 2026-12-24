import { AdminUserService } from '../service/admin-user.service';
import { UserDatasource } from './user-datasource';
describe('UserDatasource', () => {
  it('should create an instance', () => {
    const userService = jasmine.createSpyObj<AdminUserService>('AdminUserService', ['getUsersList']);
    expect(new UserDatasource(userService)).toBeTruthy();
  });
});
