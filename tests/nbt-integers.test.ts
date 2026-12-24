import { expect, test } from "bun:test";
import { inferTag, readNbtBuffer, TAG_DOUBLE, TAG_INT, TAG_LONG, writeNbtBuffer } from "../src/nbt";

test("NBT keeps both signed int boundaries and widens larger integers", () => {
  expect(inferTag(-2147483648).tag).toBe(TAG_INT);
  expect(inferTag(2147483647).tag).toBe(TAG_INT);
  for (const value of [-2147483649, 2147483648, Number.MAX_SAFE_INTEGER]) {
    const tag = inferTag(value);
    expect(tag.tag).toBe(TAG_LONG);
    expect(readNbtBuffer(writeNbtBuffer({ value: tag }))).toEqual({ value });
  }
});

test("NBT lists use a single numeric width in either order", () => {
  for (const values of [[1, 4294967296], [-4294967296, 0], [4294967296, 0.25]]) {
    const bytes = writeNbtBuffer({ values: inferTag(values), after: inferTag("end") });
    expect(readNbtBuffer(bytes)).toEqual({ values, after: "end" });
  }
  expect(inferTag([4294967296, 0, 1], "Pos")).toMatchObject({ elemTag: TAG_DOUBLE });
});
