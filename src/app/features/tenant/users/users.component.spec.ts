import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { AuthService } from '../../../core/auth/auth.service';
import { ConfirmService } from '../../../core/confirm/confirm.service';
import { Notifier } from '../../../core/notifier.service';
import { LocationContext } from '../../../core/tenant/location-context.service';
import { UsersComponent } from './users.component';
import { RoleOption, TenantUser, UsersService } from './users.service';

describe('UsersComponent', () => {
  let component: UsersComponent;
  let usersSpy: jasmine.SpyObj<UsersService>;
  let notifierSpy: jasmine.SpyObj<Notifier>;
  const roles: RoleOption[] = [
    { id: 'r-admin', name: 'Admin', description: 'Full access.', isSystem: true },
    { id: 'r-manager', name: 'Manager', description: 'Edits products.', isSystem: false },
    { id: 'r-warehouse', name: 'Warehouse', description: 'Looks up products.', isSystem: false }
  ];
  let rows: TenantUser[];

  beforeEach(() => {
    rows = [
      { id: 'u1', email: 'owner@example.com', fullName: 'Owner', roleId: 'r-admin', enabled: true, createdAt: '2026-01-01', allLocations: true, locationIds: [] },
      { id: 'u2', email: 'kiran@example.com', fullName: 'Kiran', roleId: 'r-warehouse', enabled: true, createdAt: '2026-01-02', allLocations: false, locationIds: ['l2'] }
    ];
    usersSpy = jasmine.createSpyObj<UsersService>('UsersService', ['list', 'roles', 'create', 'setRole', 'setEnabled', 'setLocations']);
    usersSpy.list.and.callFake(() => Promise.resolve(rows.map(row => ({ ...row }))));
    usersSpy.roles.and.resolveTo(roles);
    usersSpy.create.and.resolveTo();
    usersSpy.setRole.and.resolveTo();
    usersSpy.setEnabled.and.resolveTo();
    usersSpy.setLocations.and.resolveTo();
    notifierSpy = jasmine.createSpyObj<Notifier>('Notifier', ['info', 'error']);
    TestBed.configureTestingModule({
      providers: [
        { provide: UsersService, useValue: usersSpy },
        { provide: Notifier, useValue: notifierSpy },
        {
          provide: LocationContext,
          useValue: {
            locations: signal([{ id: 'l1', name: 'Main store', kind: 'store' }, { id: 'l2', name: 'Depot', kind: 'warehouse' }]),
            selectedId: signal('l1'),
            load: () => Promise.resolve()
          }
        },
        { provide: AuthService, useValue: { profile: signal({ id: 'u1' }) } },
      ]
    });
    component = TestBed.runInInjectionContext(() => new UsersComponent());
  });

  it('loads users and roles, and pre-selects the Warehouse role for a new person', async () => {
    await component.load();
    expect(component.rows.length).toBe(2);
    expect(component.roles).toEqual(roles);
    expect(component.loading).toBeFalse();
    expect(component.roleDescription('r-warehouse')).toBe('Looks up products.');
    expect(component.roleName('r-manager')).toBe('Manager');
    expect(component.form.value.roleId).toBe('r-warehouse');
  });

  it('shows an error when loading fails', async () => {
    spyOn(console, 'error');
    usersSpy.list.and.rejectWith(new Error('boom'));
    await component.load();
    expect(component.loadError).toBe('Users could not be loaded. Try again.');
    expect(component.loading).toBeFalse();
  });

  it('knows which row is the signed-in user', async () => {
    await component.load();
    expect(component.isSelf(component.rows[0])).toBeTrue();
    expect(component.isSelf(component.rows[1])).toBeFalse();
  });

  it('does not create a user from an invalid form', async () => {
    await component.create();
    expect(usersSpy.create).not.toHaveBeenCalled();
    expect(component.fieldError('fullName')).toBe('This field is required.');
  });

  it('creates a user with the chosen role, then resets the form and reloads', async () => {
    await component.load();
    usersSpy.list.calls.reset();
    component.openNew();
    component.form.setValue({ fullName: ' Meera Shah ', email: ' meera@example.com ', roleId: 'r-manager' });
    await component.create();
    expect(usersSpy.create).toHaveBeenCalledOnceWith({
      fullName: 'Meera Shah', email: 'meera@example.com', roleId: 'r-manager', allLocations: false, locationIds: ['l1']
    });
    expect(notifierSpy.info).toHaveBeenCalledWith('Invitation sent to meera@example.com.');
    expect(component.form.value).toEqual({ fullName: '', email: '', roleId: 'r-warehouse' });
    expect(usersSpy.list).toHaveBeenCalledTimes(1);
    expect(component.creating).toBeFalse();
  });

  it('keeps the form and shows the message when creating fails', async () => {
    usersSpy.create.and.rejectWith(new Error('That email already belongs to an account. Use another email.'));
    component.chosenIds = ['l1'];
    component.form.setValue({ fullName: 'Meera', email: 'meera@example.com', roleId: 'r-warehouse' });
    await component.create();
    expect(component.createError).toBe('That email already belongs to an account. Use another email.');
    expect(component.form.value.email).toBe('meera@example.com');
    expect(usersSpy.list).not.toHaveBeenCalled();
    expect(component.creating).toBeFalse();
  });

  it('changes a role, and puts the old role back with a message when the database refuses', async () => {
    await component.load();
    const kiran = component.rows[1];
    await component.changeRole(kiran, 'r-manager');
    expect(usersSpy.setRole).toHaveBeenCalledWith('u2', 'r-manager');
    expect(kiran.roleId).toBe('r-manager');

    spyOn(console, 'error');
    usersSpy.setRole.and.rejectWith(new Error('a workspace needs at least one enabled admin'));
    await component.changeRole(kiran, 'r-warehouse');
    expect(kiran.roleId).toBe('r-manager');
    expect(notifierSpy.error).toHaveBeenCalledWith('Every workspace needs at least one enabled admin.');
  });

  it('disables and enables a user', async () => {
    await component.load();
    const kiran = component.rows[1];
    await component.toggleEnabled(kiran);
    expect(usersSpy.setEnabled).toHaveBeenCalledWith('u2', false);
    expect(kiran.enabled).toBeFalse();
    await component.toggleEnabled(kiran);
    expect(kiran.enabled).toBeTrue();
  });

  it('ignores a second change for a user while the first is in flight', async () => {
    await component.load();
    const kiran = component.rows[1];
    let release: () => void;
    usersSpy.setEnabled.and.returnValue(new Promise<void>(resolve => (release = resolve)));
    const first = component.toggleEnabled(kiran);
    await component.toggleEnabled(kiran);
    release();
    await first;
    expect(usersSpy.setEnabled).toHaveBeenCalledTimes(1);
  });
  it('asks before disabling someone, and does nothing when the answer is no', async () => {
    const ask = spyOn(TestBed.inject(ConfirmService), 'ask').and.returnValues(Promise.resolve(false), Promise.resolve(true));
    await component.load();
    const kiran = component.rows[1];
    await component.confirmToggle(kiran);
    expect(usersSpy.setEnabled).not.toHaveBeenCalled();
    await component.confirmToggle(kiran);
    expect(ask.calls.mostRecent().args[0].title).toBe('Disable this person?');
    expect(usersSpy.setEnabled).toHaveBeenCalledWith('u2', false);
  });

  it('starts a new person at the location the inviter is working at', async () => {
    await component.load();
    component.openNew();
    expect(component.scope).toBe('chosen');
    expect(component.chosenIds).toEqual(['l1']);
  });

  it('does not invite someone limited to chosen locations without a location', async () => {
    await component.load();
    component.openNew();
    component.chosenIds = [];
    component.form.patchValue({ fullName: 'Meera', email: 'meera@example.com' });
    await component.create();
    expect(component.scopeProblem).toBe('Choose at least one location.');
    expect(usersSpy.create).not.toHaveBeenCalled();
  });

  it('gives an admin every location without asking', async () => {
    await component.load();
    component.openNew();
    component.chosenIds = [];
    component.form.setValue({ fullName: 'Meera', email: 'meera@example.com', roleId: 'r-admin' });
    await component.create();
    expect(usersSpy.create).toHaveBeenCalledOnceWith({
      fullName: 'Meera', email: 'meera@example.com', roleId: 'r-admin', allLocations: true
    });
  });

  it('shows where each person works', async () => {
    await component.load();
    expect(component.locationsLabel(component.rows[0])).toBe('All locations');
    expect(component.locationsLabel(component.rows[1])).toBe('Depot');
    expect(component.locationsLabel({ ...component.rows[1], locationIds: [] })).toBe('No locations');
  });

  it('only lets someone with every location hand out every location', async () => {
    await component.load();
    expect(component.canGrantAll).toBeTrue();
    component.rows[0].allLocations = false;
    expect(component.canGrantAll).toBeFalse();
  });

  it('saves the locations of a person and shows them', async () => {
    await component.load();
    const kiran = component.rows[1];
    component.openLocations(kiran);
    expect(component.scope).toBe('chosen');
    expect(component.chosenIds).toEqual(['l2']);
    component.chosenIds = ['l1', 'l2'];
    await component.saveLocations();
    expect(usersSpy.setLocations).toHaveBeenCalledWith('u2', false, ['l1', 'l2']);
    expect(kiran.locationIds).toEqual(['l1', 'l2']);
    expect(component.locationsDialogOpen).toBeFalse();
    component.openLocations(kiran);
    component.scope = 'all';
    await component.saveLocations();
    expect(usersSpy.setLocations).toHaveBeenCalledWith('u2', true, ['l1', 'l2']);
    expect(kiran.allLocations).toBeTrue();
    expect(kiran.locationIds).toEqual([]);
  });

  it('keeps the dialog open with the database sentence when the locations are refused', async () => {
    spyOn(console, 'error');
    await component.load();
    component.openLocations(component.rows[1]);
    usersSpy.setLocations.and.rejectWith(new Error('You can only give access to locations you have.'));
    await component.saveLocations();
    expect(component.locationsError).toBe('You can only give access to locations you have.');
    expect(component.locationsDialogOpen).toBeTrue();
    expect(component.savingLocations).toBeFalse();
  });

  it('does not save a person limited to chosen locations with none chosen', async () => {
    await component.load();
    component.openLocations(component.rows[1]);
    component.chosenIds = [];
    await component.saveLocations();
    expect(usersSpy.setLocations).not.toHaveBeenCalled();
  });
});
