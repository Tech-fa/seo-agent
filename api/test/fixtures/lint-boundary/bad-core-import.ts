// Fixture: pack must not import core internals (only sdk).
import { something } from '../../../core/store/sqlite-store';

export const x = something;