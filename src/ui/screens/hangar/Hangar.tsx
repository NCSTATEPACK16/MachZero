/**
 * The Hangar Bay garage (SPEC §13, IMPLEMENTATION §G), behind the `hangar` flag. Placeholder until G1 step 7: it shows
 * the old garage.
 */
import type { App } from '../../../app/App';
import { Garage } from '../Garage';

export function Hangar({ app }: { app: App }) {
  return <Garage app={app} />;
}
