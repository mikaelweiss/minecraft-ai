# Raw-command redstone contraption with typical manual coordinate bugs:
# - Missing facing state on observer and piston
# - Redstone wire placed over air (unsupported)
# - Floating stray repeater
fill 0 0 0 5 0 3 minecraft:smooth_stone
setblock 0 1 0 minecraft:redstone_wire
setblock 1 1 0 minecraft:repeater[facing=east,delay=3]
setblock 2 1 0 minecraft:repeater[facing=east,delay=3]
setblock 3 1 0 minecraft:redstone_wire
setblock 3 1 1 minecraft:redstone_wire
setblock 2 1 1 minecraft:repeater[facing=west,delay=3]
setblock 1 1 1 minecraft:repeater[facing=west,delay=3]
setblock 0 1 1 minecraft:redstone_wire
setblock 3 1 2 minecraft:redstone_wire
setblock 3 1 4 minecraft:redstone_wire
setblock 3 1 5 minecraft:observer
setblock 3 1 6 minecraft:sticky_piston
setblock 1 3 1 minecraft:repeater[facing=east]
