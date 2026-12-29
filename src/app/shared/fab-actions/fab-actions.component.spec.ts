import { TestBed } from '@angular/core/testing';
import { FabActionsComponent } from './fab-actions.component';

describe('FabActionsComponent', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({ imports: [FabActionsComponent] });
  });

  it('emits primary and secondary actions independently', () => {
    const fixture = TestBed.createComponent(FabActionsComponent);
    fixture.componentRef.setInput('primaryLabel', 'Create product');
    fixture.componentRef.setInput('secondaryLabel', 'Import Excel');
    const primary = jasmine.createSpy('primary');
    const secondary = jasmine.createSpy('secondary');
    fixture.componentInstance.primary.subscribe(primary);
    fixture.componentInstance.secondary.subscribe(secondary);
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    expect(host.querySelector('.fab-primary span')?.textContent?.trim()).toBe('Create product');
    expect(host.querySelector('.fab-secondary span')?.textContent?.trim()).toBe('Import Excel');
    host.querySelector<HTMLButtonElement>('.fab-primary')?.click();
    expect(primary).toHaveBeenCalledTimes(1);
    expect(secondary).not.toHaveBeenCalled();
    host.querySelector<HTMLButtonElement>('.fab-secondary')?.click();
    expect(secondary).toHaveBeenCalledTimes(1);
    expect(primary).toHaveBeenCalledTimes(1);
  });

  it('omits the secondary action when no label is supplied', () => {
    const fixture = TestBed.createComponent(FabActionsComponent);
    fixture.componentRef.setInput('primaryLabel', 'Create product');
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    expect(host.querySelector('.fab-primary')).not.toBeNull();
    expect(host.querySelector('.fab-secondary')).toBeNull();
  });
});
