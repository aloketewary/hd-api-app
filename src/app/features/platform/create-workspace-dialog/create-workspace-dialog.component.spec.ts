import { TestBed } from '@angular/core/testing';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { MessageService } from '@openng/optimus-ui/api';
import { Busy } from '../../../core/busy/busy.service';
import { PlatformService } from '../platform.service';
import { CreateWorkspaceDialogComponent } from './create-workspace-dialog.component';

describe('CreateWorkspaceDialogComponent', () => {
  let platform: jasmine.SpyObj<PlatformService>;

  beforeEach(() => {
    platform = jasmine.createSpyObj<PlatformService>('PlatformService', ['createTenant']);
    TestBed.configureTestingModule({
      providers: [{ provide: PlatformService, useValue: platform }, MessageService, provideNoopAnimations()]
    });
  });

  function open() {
    const fixture = TestBed.createComponent(CreateWorkspaceDialogComponent);
    fixture.componentInstance.visible.set(true);
    fixture.detectChanges();
    fixture.componentInstance.form.setValue({
      name: 'Nandi Hardware',
      slug: 'nandi-hardware',
      adminFullName: 'Asha Nandi',
      adminEmail: 'owner@example.com'
    });
    return fixture;
  }

  it('blocks the screen while creating and shows the error afterwards', async () => {
    let fail!: (error: Error) => void;
    platform.createTenant.and.returnValue(new Promise<void>((_, reject) => (fail = reject)));
    const fixture = open();
    const busy = TestBed.inject(Busy);

    const pending = fixture.componentInstance.submit();
    expect(busy.active()).toBeTrue();
    expect(busy.message()).toContain('Creating the workspace');

    fail(new Error('Could not send the invitation email.'));
    await pending;
    fixture.detectChanges();

    expect(busy.active()).toBeFalse();
    expect(document.body.textContent).toContain('Could not send the invitation email.');
  });

  it('closes and releases the blocker when the workspace is created', async () => {
    platform.createTenant.and.resolveTo();
    const fixture = open();
    const created = jasmine.createSpy('created');
    fixture.componentInstance.created.subscribe(created);

    await fixture.componentInstance.submit();

    expect(fixture.componentInstance.visible()).toBeFalse();
    expect(created).toHaveBeenCalledTimes(1);
    expect(TestBed.inject(Busy).active()).toBeFalse();
  });
});
