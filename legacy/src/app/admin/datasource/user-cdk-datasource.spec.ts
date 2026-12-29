import { AdminUserService } from '../service/admin-user.service';
import { UserCdkDatasource } from './user-cdk-datasource';
describe('UserCdkDatasource', () => {
  it('should create an instance', () => {
    const userService = jasmine.createSpyObj<AdminUserService>('AdminUserService', ['getUsersList']);
    expect(new UserCdkDatasource(userService)).toBeTruthy();
  });
});
