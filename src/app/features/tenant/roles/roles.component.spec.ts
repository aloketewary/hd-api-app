import { TestBed } from '@angular/core/testing';
import { AuthService } from '../../../core/auth/auth.service';
import { Notifier } from '../../../core/notifier.service';
import { RolesComponent } from './roles.component';
import { PermissionInfo, RoleRow, RolesService } from './roles.service';

describe('RolesComponent', () => {
  let component: RolesComponent;
  let rolesSpy: jasmine.SpyObj<RolesService>;
  let notifierSpy: jasmine.SpyObj<Notifier>;
  let held: string[];
  const permissions: PermissionInfo[] = [
    { code: 'products.view', group: 'Products', description: 'See products.' },
    { code: 'products.manage', group: 'Products', description: 'Change products.' },
    { code: 'roles.manage', group: 'People', description: 'Edit roles.' }
  ];
  const admin: RoleRow = { id: 'r1', name: 'Admin', description: 'Full access.', isSystem: true, permissions: ['products.manage', 'products.view', 'roles.manage'] };
  const staff: RoleRow = { id: 'r2', name: 'Staff', description: 'Looks up.', isSystem: false, permissions: ['products.view'] };

  beforeEach(() => {
    held = ['products.view', 'roles.manage'];
    rolesSpy = jasmine.createSpyObj<RolesService>('RolesService', ['permissions', 'list', 'save', 'remove']);
    rolesSpy.permissions.and.resolveTo(permissions);
    rolesSpy.list.and.resolveTo([admin, staff]);
    rolesSpy.save.and.resolveTo();
    rolesSpy.remove.and.resolveTo();
    notifierSpy = jasmine.createSpyObj<Notifier>('Notifier', ['info', 'error']);
    TestBed.configureTestingModule({
      providers: [
        { provide: RolesService, useValue: rolesSpy },
        { provide: Notifier, useValue: notifierSpy },
        { provide: AuthService, useValue: { can: (code: string) => held.includes(code) } },
      ]
    });
    component = TestBed.runInInjectionContext(() => new RolesComponent());
  });

  it('loads roles and groups the permissions', async () => {
    await component.load();
    expect(component.rows.length).toBe(2);
    expect(component.groups.map(group => group.name)).toEqual(['Products', 'People']);
    expect(component.total).toBe(3);
    expect(component.describe(staff)).toBe('1 of 3 permissions');
  });

  it('shows an error when loading fails', async () => {
    spyOn(console, 'error');
    rolesSpy.list.and.rejectWith(new Error('boom'));
    await component.load();
    expect(component.loadError).toBe('Roles could not be loaded. Try again.');
  });

  it('lets a user switch on only permissions it holds, and switch off any the role has', async () => {
    await component.load();
    component.startNew();
    expect(component.canToggle('products.view')).toBeTrue();
    expect(component.canToggle('products.manage')).toBeFalse();
    component.edit({ ...staff, permissions: ['products.view', 'products.manage'] });
    expect(component.canToggle('products.manage')).toBeTrue();
  });

  it('locks the Admin role completely', async () => {
    await component.load();
    component.edit(admin);
    expect(component.canToggle('products.view')).toBeFalse();
    await component.save();
    expect(rolesSpy.save).not.toHaveBeenCalled();
  });

  it('creates a role with the chosen permissions, then clears the form and reloads', async () => {
    await component.load();
    rolesSpy.list.calls.reset();
    component.startNew();
    component.form.setValue({ name: ' Cashier ', description: ' Sells. ' });
    component.toggle('products.view');
    await component.save();
    expect(rolesSpy.save).toHaveBeenCalledOnceWith(null, 'Cashier', 'Sells.', ['products.view']);
    expect(notifierSpy.info).toHaveBeenCalledWith('Cashier was created.');
    expect(component.form.value.name).toBe('');
    expect(component.selected.size).toBe(0);
    expect(rolesSpy.list).toHaveBeenCalledTimes(1);
  });

  it('updates the role being edited', async () => {
    await component.load();
    component.edit(staff);
    component.form.patchValue({ name: 'Counter staff' });
    component.toggle('products.view');
    await component.save();
    expect(rolesSpy.save).toHaveBeenCalledOnceWith('r2', 'Counter staff', 'Looks up.', []);
    expect(notifierSpy.info).toHaveBeenCalledWith('Counter staff was updated.');
  });

  it('does not save an unnamed role', async () => {
    component.startNew();
    await component.save();
    expect(rolesSpy.save).not.toHaveBeenCalled();
    expect(component.fieldError('name')).toBe('This field is required.');
  });

  it('shows the sentence the database sent when saving is refused', async () => {
    spyOn(console, 'error');
    rolesSpy.save.and.rejectWith({ code: 'P0001', message: 'You can only give permissions you hold yourself.' });
    component.startNew();
    component.form.setValue({ name: 'Grab', description: '' });
    await component.save();
    expect(component.saveError).toBe('You can only give permissions you hold yourself.');
    expect(component.saving).toBeFalse();
  });

  it('asks before deleting, and explains a role that is still in use', async () => {
    await component.load();
    spyOn(window, 'confirm').and.returnValues(false, true);
    await component.remove(staff);
    expect(rolesSpy.remove).not.toHaveBeenCalled();

    spyOn(console, 'error');
    rolesSpy.remove.and.rejectWith({ code: '23503', message: 'violates foreign key constraint' });
    await component.remove(staff);
    expect(notifierSpy.error).toHaveBeenCalledWith('This role is still given to people. Move them to another role first.');
  });

  it('never deletes the Admin role', async () => {
    await component.load();
    await component.remove(admin);
    expect(rolesSpy.remove).not.toHaveBeenCalled();
  });
});
