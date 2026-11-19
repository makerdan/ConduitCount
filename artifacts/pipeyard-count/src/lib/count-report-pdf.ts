import pdfMake from 'pdfmake/build/pdfmake';
import fonts from 'pdfmake/build/vfs_fonts';
import type { Content, TableCell, TDocumentDefinitions } from 'pdfmake/interfaces';
import type { CountReport } from './count-report-data';
import type { ReportPhotos } from './count-report-photos';

const ink = '#202f2d';
const green = '#315e45';
const muted = '#536660';
const paper = '#edf2ed';
const number = (value: number) => String(value).replace(/^(-?\d+)(?=\.|$)/,
  whole => whole.replace(/\B(?=(\d{3})+(?!\d))/g, ','));
const margin: [number, number, number, number] = [36, 43, 36, 45];
const pageContentWidth = 612 - margin[0] - margin[2]; // US Letter in points

function reportDefinition(report: CountReport, appendix?: ReportPhotos): TDocumentDefinitions {
  const groups = [...report.groups.values()].filter(group => group.rows.length);
  const noteTextLength = groups.reduce((total, group) => total + group.rows.reduce(
    (sum, row) => sum + row.entryNote.length + row.description.length, 0), 0);
  if (report.rowCount > 5000 || noteTextLength > 2_000_000) {
    throw new Error('This count is too large for PDF. Use the spreadsheet export for the full count.');
  }
  const showContents = report.rowCount > 12 || groups.length > 5 ||
    noteTextLength > 1900 || (appendix?.photos.length ?? 0) > 4;
  const contents = groups.map((group, index) => ({ name: group.name, id: `area-${index + 1}` }));
  if (appendix) contents.push({ name: 'Photo evidence appendix', id: 'photo-evidence' });
  const body: Content[] = [
    { text: 'ConduitCount  /  INVENTORY REPORT', color: green, bold: true, characterSpacing: 1, fontSize: 10 },
    { text: report.title, fontSize: 25, bold: true, margin: [0, 9, 0, 6] },
    { text: `Yard: ${report.yard}\nCount date: ${report.date.slice(0, 10)}`, color: muted, lineHeight: 1.25 },
    { text: report.status === 'completed' ? 'COMPLETE' : 'IN PROGRESS  /  Saved counts only',
      bold: true, color: report.status === 'completed' ? green : '#805019', margin: [0, 8, 0, 12] },
    {
      table: { widths: ['*', '*'], body: [[
        { stack: [{ text: 'TOTAL PIECES', style: 'metricLabel' }, { text: number(report.pieces), style: 'metric' }], fillColor: paper },
        { stack: [{ text: 'TOTAL LINEAR FEET', style: 'metricLabel' }, { text: `${number(report.feet)} ft`, style: 'metric' }], fillColor: paper },
      ]] },
      layout: { hLineWidth: () => 0, vLineWidth: () => 0, paddingLeft: () => 11, paddingTop: () => 8, paddingBottom: () => 8 },
      margin: [0, 0, 0, 14],
    },
  ];
  if (showContents && contents.length) {
    body.push({ text: 'Contents', style: 'section', margin: [0, 0, 0, 5] });
    for (const entry of contents) {
      body.push({ columns: [
        { text: entry.name, linkToDestination: entry.id, decoration: 'underline', color: green, width: pageContentWidth - 36 },
        { pageReference: entry.id, width: 30, alignment: 'right', color: muted },
      ], margin: [0, 0, 0, 4] });
    }
    body.push({ text: '', margin: [0, 0, 0, 7] });
  }
  if (!groups.length) body.push({ text: 'No saved count lines.', color: muted });
  for (const [index, group] of groups.entries()) {
    body.push({ text: group.name, id: contents[index].id, headlineLevel: 1, style: 'section',
      margin: [0, 0, 0, 4] });
    const heading: TableCell[] = [{
      text: `${group.name}  /  Subtotal: ${number(group.pieces)} pieces / ${number(group.feet)} ft`,
      fontSize: 9, color: green, colSpan: 4, fillColor: paper,
    }, {}, {}, {}];
    const labels: TableCell[] = ['Item / saved note', 'Count breakdown', 'Pieces', 'Linear feet'].map((text, i) => ({
      text, bold: true, color: ink, fillColor: '#f5f6f4', alignment: i > 1 ? 'right' : 'left',
    }));
    const rows = group.rows.map((row): TableCell[] => [
      { stack: [
        { text: `${row.vendor} / ${row.sku}`, bold: true },
        { text: row.description, margin: [0, 3, 0, 0] },
        ...(row.entryNote ? [{ text: `Note: ${row.entryNote}`, color: muted, margin: 0 as const }] : []),
      ] },
      { text: [
        `${number(row.length)} ft stock length`,
        `${number(row.primarySingles)} singles`,
        `${number(row.primaryBundleCount)} bundles × ${row.primaryBundleSize}`,
        `${number(row.overstockSingles)} other loose`,
        ...row.overstockLifts.map(lift => `${number(lift.liftCount)} lifts × ${number(lift.piecesPerLift)}`),
        `${number(row.damagedSingles)} damaged`,
      ].join('\n'), fontSize: 8, lineHeight: 1.04, color: muted },
      { text: number(row.totalPieces), alignment: 'right', bold: true },
      { text: number(row.totalLinearFeet), alignment: 'right', bold: true },
    ]);
    body.push({
      // Fixed widths let pdfmake hard-wrap unbroken descriptions inside the cell.
      // A star column can grow to the width of one word and push totals off-page.
      table: { headerRows: 2, widths: [pageContentWidth - 64 - 108 - 65 - 78, 108, 65, 78], body: [heading, labels, ...rows] },
      layout: {
        hLineWidth: i => i === 0 ? 0 : 0.5, vLineWidth: () => 0, hLineColor: () => '#d8e0db',
        paddingLeft: () => 8, paddingRight: () => 8, paddingTop: () => 5, paddingBottom: () => 6,
      },
      margin: [0, 0, 0, 13],
    });
  }
  if (appendix) {
    body.push({ text: 'Photo evidence appendix', id: 'photo-evidence', style: 'section',
      ...(appendix.photos.some(photo => photo.image) ? { pageBreak: 'before' } : {}),
      margin: [0, 0, 0, 5] },
    { text: 'Saved photos are supporting evidence only. They do not prove that quantities were applied to the count.',
      color: muted, margin: [0, 0, 0, 10] });
    for (const notice of appendix.notices) body.push({ text: notice, color: muted, margin: [0, 0, 0, 8] });
    if (!appendix.photos.length && !appendix.notices.length) body.push({ text: 'No saved photos.', color: muted });
    for (const photo of appendix.photos) {
      body.push({
        stack: [
          { text: photo.caption, bold: true, margin: [0, 0, 0, 4] },
          photo.image ? { image: photo.image, fit: [510, 252] } : { text: photo.unavailable ?? '', color: muted },
        ], unbreakable: true, margin: [0, 0, 0, 12],
      });
    }
  }
  return {
    pageSize: 'LETTER', pageMargins: margin, content: body, defaultStyle: { color: ink, fontSize: 9.5 },
    pageBreakBefore: (node, page) => node.headlineLevel === 1 && !page.getFollowingNodesOnPage().length,
    info: { title: `${report.title} — Yard Count Report`, author: 'ConduitCount', subject: 'Saved inventory count' },
    header: page => page === 1 ? '' : ({ text: 'CONDUITCOUNT  /  YARD COUNT REPORT', color: green,
      bold: true, fontSize: 8, characterSpacing: 0.7, margin: [36, 21, 36, 0] }),
    footer: (page, pages) => ({ columns: [
      { text: 'ConduitCount  /  Saved inventory', width: '*' },
      { text: `Page ${page} of ${pages}`, alignment: 'right', width: 'auto' },
    ], color: muted, fontSize: 8, margin: [36, 12, 36, 0] }),
    styles: {
      metricLabel: { fontSize: 8, color: muted, bold: true },
      metric: { fontSize: 20, bold: true, color: ink },
      section: { fontSize: 13, bold: true, color: ink },
    },
  };
}

export async function createCountReportPdf(report: CountReport, appendix?: ReportPhotos): Promise<Blob> {
  pdfMake.addVirtualFileSystem(fonts);
  return pdfMake.createPdf(reportDefinition(report, appendix)).getBlob();
}
