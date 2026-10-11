import {
  Image,
  FileText,
  CircuitBoard,
  Component,
  Workflow,
  Box,
  Shapes,
  ShoppingBag,
  Link2,
  File,
} from 'lucide-react';
import { resourceKind } from '../lib/resources';
const icons = {
  Image,
  Datasheet: FileText,
  Footprint: CircuitBoard,
  Symbol: Component,
  Schematic: Workflow,
  '3D model': Box,
  'CAD resources': Shapes,
  Product: ShoppingBag,
  Reference: Link2,
  Other: File,
};
export default function ResourceIcon({ resource, kind, size = 18, ...props }) {
  const Icon = icons[resource ? resourceKind(resource) : kind] || File;
  return <Icon size={size} aria-hidden="true" {...props} />;
}
