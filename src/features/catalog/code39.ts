const characters = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ-. $/+%*";
const encodings = [
  0x034, 0x121, 0x061, 0x160, 0x031, 0x130, 0x070, 0x025, 0x124, 0x064,
  0x109, 0x049, 0x148, 0x019, 0x118, 0x058, 0x00d, 0x10c, 0x04c, 0x01c,
  0x103, 0x043, 0x142, 0x013, 0x112, 0x052, 0x007, 0x106, 0x046, 0x016,
  0x181, 0x0c1, 0x1c0, 0x091, 0x190, 0x0d0, 0x085, 0x184, 0x0c4, 0x0a8,
  0x0a2, 0x08a, 0x02a, 0x094,
];

export function code39(value: string) {
  if (!/^[0-9A-Z. $/+%-]{1,24}$/.test(value)) return null;

  const bars: { x: number; width: number }[] = [];
  let x = 10;
  for (const character of "*" + value + "*") {
    const pattern = encodings[characters.indexOf(character)];
    for (let element = 0; element < 9; element++) {
      const width = pattern & (1 << (8 - element)) ? 3 : 1;
      if (element % 2 === 0) bars.push({ x, width });
      x += width;
    }
    x += 1;
  }
  return { bars, width: x + 9 };
}
