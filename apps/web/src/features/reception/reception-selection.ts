import { z } from 'zod';

const price=z.object({revision:z.uuid(),amount:z.string(),currency:z.string(),source:z.string(),rate:z.string()});
export const item=z.object({configurationRevision:z.uuid(),code:z.string(),name:z.string(),
  price:price.nullish(),proposedPriceChanged:z.boolean().optional(),configurationChanged:z.boolean().optional(),
  compositionRevision:z.uuid().nullish(),compositionCode:z.string().nullish(),compositionName:z.string().nullish()});
export const option=item.extend({kind:z.enum(['TEST','PACKAGE','PROFILE']),
  components:z.array(z.object({revision:z.uuid(),code:z.string(),name:z.string()})),
});
export type Option=z.infer<typeof option>;
type Item=z.infer<typeof item>;
export type SelectedItem=Item & {componentCodes?:string[]};

export function reopenSelections(items:Item[]):SelectedItem[] {
  const selections=new Map<string,SelectedItem>();
  for (const component of items) {
    const source=component.compositionRevision;
    const previous=source ? selections.get(source) : undefined;
    if (source) {
      selections.set(source,{configurationRevision:source,code:component.compositionCode ?? 'Group',
        name:component.compositionName ?? (previous ? previous.name+', '+component.name : component.name),
        componentCodes:[...(previous?.componentCodes ?? []),component.code],
        price:component.price,proposedPriceChanged:component.proposedPriceChanged,
        configurationChanged:component.configurationChanged || previous?.configurationChanged});
    } else {
      selections.set(component.configurationRevision,component);
    }
  }
  return [...selections.values()];
}

export function overlappingCodes(items:SelectedItem[]):string[] {
  const seen=new Set<string>();
  const overlaps=new Set<string>();
  for (const selection of items) {
    for (const code of selection.componentCodes ?? [selection.code]) {
      if (seen.has(code)) overlaps.add(code);
      seen.add(code);
    }
  }
  return [...overlaps];
}
