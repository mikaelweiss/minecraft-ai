# Sample raw-command cottage demonstrating typical manual coordinate drift
fill 0 0 0 10 0 8 minecraft:cobblestone
fill 0 1 0 10 5 0 minecraft:oak_planks
fill 0 1 8 10 5 8 minecraft:oak_planks
fill 0 1 0 0 5 8 minecraft:oak_planks
fill 10 1 0 10 5 8 minecraft:oak_planks
fill 0 1 0 0 5 0 minecraft:oak_log
fill 10 1 0 10 5 0 minecraft:oak_log
fill 0 1 8 0 5 8 minecraft:oak_log
fill 10 1 8 10 5 8 minecraft:oak_log

# Doorway (classic raw error: single door block without upper half)
setblock 5 1 8 minecraft:air
setblock 5 2 8 minecraft:air
setblock 5 1 8 minecraft:oak_door[facing=north,half=lower]

# Windows
fill 2 2 8 3 3 8 minecraft:glass_pane
fill 7 2 8 8 3 8 minecraft:glass_pane

# Pitched roof (missing ridge blocks leaving a sky leak + unoriented stairs)
fill -1 5 -1 11 5 -1 minecraft:spruce_stairs
fill -1 5 9 11 5 9 minecraft:spruce_stairs
fill -1 6 0 11 6 0 minecraft:spruce_stairs[facing=south]
fill -1 6 8 11 6 8 minecraft:spruce_stairs[facing=north]
fill -1 7 1 11 7 1 minecraft:spruce_stairs[facing=south]
fill -1 7 7 11 7 7 minecraft:spruce_stairs[facing=north]
fill -1 8 2 11 8 2 minecraft:spruce_stairs[facing=south]
fill -1 8 6 11 8 6 minecraft:spruce_stairs[facing=north]
fill -1 9 3 11 9 3 minecraft:spruce_stairs[facing=south]
fill -1 9 5 11 9 5 minecraft:spruce_stairs[facing=north]

# Porch (detached lantern floating above)
fill 2 0 9 8 0 11 minecraft:oak_planks
fill 2 1 11 2 3 11 minecraft:oak_log
fill 8 1 11 8 3 11 minecraft:oak_log
fill 2 4 9 8 4 11 minecraft:spruce_slab
setblock 5 6 12 minecraft:lantern
