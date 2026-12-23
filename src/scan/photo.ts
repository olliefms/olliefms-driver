// Makes a phone's photo small enough to send from a truck stop, and still sharp enough to read.

const LONG = 2_200;
const QUALITY = 0.82;

/** A photo as JPEG at a readable size. What the browser can't draw, such as a PDF, stays as it is. */
export async function shrink(file: Blob): Promise<ArrayBuffer> {
  try {
    // Turned the way the phone was held.
    const image = await createImageBitmap(file, { imageOrientation: "from-image" });
    const by = Math.min(1, LONG / Math.max(image.width, image.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(image.width * by);
    canvas.height = Math.round(image.height * by);
    const pen = canvas.getContext("2d");
    if (!pen) throw new Error("No canvas");
    // A see-through picture would turn black.
    pen.fillStyle = "white";
    pen.fillRect(0, 0, canvas.width, canvas.height);
    pen.drawImage(image, 0, 0, canvas.width, canvas.height);
    image.close();
    const made = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/jpeg", QUALITY));
    canvas.width = 0; // gives its memory back at once, which iPhones have little of
    if (!made) throw new Error("No picture");
    return await made.arrayBuffer();
  } catch {
    return await file.arrayBuffer();
  }
}

/** What the first bytes say it is, for showing it again. */
export function typeOf(data: ArrayBuffer): string {
  const [a, b, c] = new Uint8Array(data.slice(0, 3));
  if (a === 0x25 && b === 0x50 && c === 0x44) return "application/pdf";
  if (a === 0xff && b === 0xd8) return "image/jpeg";
  if (a === 0x89 && b === 0x50) return "image/png";
  return "";
}
