import { useId } from 'react';
import type { CatalogItem } from '@workspace/api-client-react';
import { emtTapeColor, feetPerBundle, parseBundleSize } from '@/lib/catalog-bundles';

export function CatalogBundleFields({ value, onChange, length, inputClassName, prefix }: {
  value: string;
  onChange: (value: string) => void;
  length: CatalogItem['unitLength'] | '';
  inputClassName: string;
  prefix: string;
}) {
  const sizeId = useId();
  const feetId = useId();
  const footage = feetPerBundle(parseBundleSize(value), length);
  return <>
    <label htmlFor={sizeId} className="text-sm font-semibold">Bundle Size <span className="font-normal text-[#7b837c]">(sticks, optional)</span>
      <input id={sizeId} inputMode="numeric" value={value} onChange={event => onChange(event.target.value)} className={inputClassName} data-testid={`input-${prefix}-bundle-size`}/>
    </label>
    <div className="text-sm font-semibold">
      <label htmlFor={feetId}>Feet per bundle</label>
      <output id={feetId} htmlFor={sizeId} className="mono mt-2 block" data-testid={`output-${prefix}-bundle-feet`}>
        {footage === null ? 'Not set' : `${footage} ft`}
      </output>
    </div>
  </>;
}

export function CatalogBundleDetails({ item }: { item: CatalogItem }) {
  const footage = feetPerBundle(item.bundleSize, item.unitLength);
  const color = emtTapeColor(item);
  return <>
    <Detail label="Bundle Size" value={item.bundleSize == null ? 'Not set' : `${item.bundleSize} ${item.bundleSize === 1 ? 'stick' : 'sticks'}`} testId={`bundle-size-${item.id}`}/>
    {footage !== null && <Detail label="Feet per bundle" value={`${footage} ft`} testId={`bundle-feet-${item.id}`}/>}
    {color && <Detail label="EMT tape color" value={color} testId={`emt-tape-${item.id}`}/>}
  </>;
}

function Detail({ label, value, testId }: { label: string; value: string; testId: string }) {
  return <div>
    <span className="block text-[#7d857e]">{label}</span>
    <span className="mono mt-1 inline-block font-semibold" data-testid={testId}>{value}</span>
  </div>;
}
