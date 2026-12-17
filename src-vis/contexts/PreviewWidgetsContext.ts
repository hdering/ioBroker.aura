import { createContext } from 'react';
import type { WidgetConfig } from '../types';

/**
 * The widgets of a preview that is not in the dashboard store (the page assistant's live
 * preview), by id. A widget that reads another widget's settings (an Amortisation tile
 * reading the widget that holds the system's details) looks here before the store.
 */
export const PreviewWidgetsContext = createContext<ReadonlyMap<string, WidgetConfig> | null>(null);
