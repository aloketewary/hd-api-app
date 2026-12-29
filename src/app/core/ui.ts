import { PIcon } from '@primeicons/angular/p-icon';
import { ButtonModule } from '@openng/optimus-ui/button';
import { CardModule } from '@openng/optimus-ui/card';
import { CheckboxModule } from '@openng/optimus-ui/checkbox';
import { IconFieldModule } from '@openng/optimus-ui/iconfield';
import { InputIconModule } from '@openng/optimus-ui/inputicon';
import { InputTextModule } from '@openng/optimus-ui/inputtext';
import { SelectModule } from '@openng/optimus-ui/select';
import { TableModule } from '@openng/optimus-ui/table';

/**
 * The Optimus pieces the pages use. Spread it into a standalone component's imports.
 * PIcon is the PrimeIcons directive for `pIcon="name"` on svg elements.
 */
export const UI = [ButtonModule, CardModule, CheckboxModule, IconFieldModule, InputIconModule, InputTextModule, SelectModule, TableModule, PIcon];
