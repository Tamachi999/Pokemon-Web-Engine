// Resolucion de recursos para el motor: traduce un ID de recurso (incluido en
// el manifiesto o importado en la biblioteca) a una fuente cargable por Phaser.

import { findResource, type ResourceCategory } from '../assets/library';

export interface EngineResourceSource {
  readonly id: string;
  readonly category: ResourceCategory;
  /** Ruta estatica (recursos incluidos) o blob URL (recursos importados). */
  readonly url: string;
  readonly frameWidth?: number;
  readonly frameHeight?: number;
}

export type ResourceResolver = (resourceId: string) => EngineResourceSource | null;

/** Resolvedor por defecto: solo recursos del manifiesto incluido. */
export function builtinResourceResolver(resourceId: string): EngineResourceSource | null {
  const resource = findResource(resourceId);
  if (!resource) return null;
  return {
    id: resource.id,
    category: resource.category,
    url: resource.path,
    ...(resource.dimensions?.frameWidth ? { frameWidth: resource.dimensions.frameWidth } : {}),
    ...(resource.dimensions?.frameHeight ? { frameHeight: resource.dimensions.frameHeight } : {}),
  };
}
