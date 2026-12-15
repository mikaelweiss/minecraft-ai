"""Picks the Stonecutter-style `//? if` branches that match one Minecraft version.

Sources stay in their 26.4 form with other versions' code commented out, the same
layout Stonecutter gives the Gradle mods, so javac can build them without Gradle.
"""
import operator
import re

MARKER = re.compile(r"^\s*(?:\*/)?//\?\s*(?:if\s+(?P<op>>=|<=|>|<|=)\s*(?P<version>[\d.]+)\s*\{|(?P<other>\}\s*else\s*\{)|\})\s*$")
COMPARE = {">=": operator.ge, "<=": operator.le, ">": operator.gt, "<": operator.lt, "=": operator.eq}


def parse(version):
    return tuple(int(part) for part in version.split("."))


def chisel(text, minecraft, name="source"):
    target = parse(minecraft)
    lines, keep, taken, first = [], None, False, False
    for number, line in enumerate(text.splitlines(keepends=True), 1):
        marker = MARKER.match(line)
        if marker and marker["op"]:
            if keep is not None:
                raise SyntaxError(f"{name}:{number}: nested //? if")
            keep = taken = COMPARE[marker["op"]](target, parse(marker["version"]))
            first = True
        elif marker and marker["other"]:
            if keep is None:
                raise SyntaxError(f"{name}:{number}: //? else without if")
            keep, first = not taken, True
        elif marker:
            if keep is None:
                raise SyntaxError(f"{name}:{number}: //? }} without if")
            keep = None
        elif keep is None or keep:
            if first and line.lstrip().startswith("/*"):
                line = line.replace("/*", "", 1)
            lines.append(line)
            first = False
            continue
        # Blank lines keep javac's line numbers pointing at the real source.
        lines.append("\n")
    if keep is not None:
        raise SyntaxError(f"{name}: //? if without closing //?}}")
    return "".join(lines)


def chisel_tree(source, target, minecraft):
    for file in sorted(source.rglob("*.java")):
        out = target / file.relative_to(source)
        out.parent.mkdir(parents=True, exist_ok=True)
        out.write_text(chisel(file.read_text(), minecraft, str(file)))
    return sorted(target.rglob("*.java"))
