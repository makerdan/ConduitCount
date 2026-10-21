from pathlib import Path

import fitz


source = Path(
    "attached_assets/Pipe_Yard_-_Pipe_&_Strut_Full_Lifts_1792615768265.pdf"
)
output_dir = Path(".agents/outputs")
output_dir.mkdir(parents=True, exist_ok=True)

document = fitz.open(source)
print(f"Pages: {document.page_count}")
for page_number, page in enumerate(document, start=1):
    image = page.get_pixmap(matrix=fitz.Matrix(2, 2), alpha=False)
    output_path = output_dir / f"pipeyard-lift-reference-page-{page_number}.png"
    image.save(output_path)
    print(f"Rendered page {page_number}: {output_path}")
