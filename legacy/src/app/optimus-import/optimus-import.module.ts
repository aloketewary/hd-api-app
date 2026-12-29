import { NgModule } from '@angular/core';
import { PIcon } from '@primeicons/angular/p-icon';
import { AutoCompleteModule } from '@openng/optimus-ui/autocomplete';
import { ButtonModule } from '@openng/optimus-ui/button';
import { CardModule } from '@openng/optimus-ui/card';
import { CheckboxModule } from '@openng/optimus-ui/checkbox';
import { DividerModule } from '@openng/optimus-ui/divider';
import { DrawerModule } from '@openng/optimus-ui/drawer';
import { FloatLabelModule } from '@openng/optimus-ui/floatlabel';
import { IconFieldModule } from '@openng/optimus-ui/iconfield';
import { InputIconModule } from '@openng/optimus-ui/inputicon';
import { InputTextModule } from '@openng/optimus-ui/inputtext';
import { MenuModule } from '@openng/optimus-ui/menu';
import { ProgressBarModule } from '@openng/optimus-ui/progressbar';
import { ProgressSpinnerModule } from '@openng/optimus-ui/progressspinner';
import { SelectModule } from '@openng/optimus-ui/select';
import { TableModule } from '@openng/optimus-ui/table';
import { ToastModule } from '@openng/optimus-ui/toast';
import { ToggleSwitchModule } from '@openng/optimus-ui/toggleswitch';
import { ToolbarModule } from '@openng/optimus-ui/toolbar';
import { TooltipModule } from '@openng/optimus-ui/tooltip';

const OPTIMUS_MODULES = [
  ButtonModule,
  CardModule,
  DividerModule,
  ToolbarModule,
  InputTextModule,
  FloatLabelModule,
  IconFieldModule,
  InputIconModule,
  SelectModule,
  AutoCompleteModule,
  CheckboxModule,
  ToggleSwitchModule,
  TableModule,
  DrawerModule,
  ToastModule,
  MenuModule,
  TooltipModule,
  ProgressBarModule,
  ProgressSpinnerModule,
  // PrimeIcons directive for `pIcon="name"` on svg elements. Optimus has no equivalent.
  PIcon,
];

@NgModule({
  imports: [...OPTIMUS_MODULES],
  exports: [...OPTIMUS_MODULES],
})
export class OptimusImportModule { }
