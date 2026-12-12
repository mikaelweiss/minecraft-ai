import { part } from "/Users/mikaelweiss/code/minecraft-ai/src/index.ts";

export default part("flush_2x2_piston_door", (b) => {
  // Base floor across the full footprint (x=0..9, y=0, z=0..6)
  b.fill([0, 0, 0], [9, 0, 6], "stone");

  // Front stone wall at z=4 (faces south/+Z), hiding all redstone behind it
  b.fill([0, 1, 4], [9, 5, 4], "stone");

  // Carve the 2x2 doorway opening in the front stone wall (x=4..5, y=1..2, z=4)
  b.carveBox([4, 1, 4], [5, 2, 4]);

  // Inner hallway side walls behind the piston chamber (z=0..1)
  b.fill([3, 1, 0], [3, 2, 1], "stone");
  b.fill([6, 1, 0], [6, 2, 1], "stone");

  // Hallway and mechanism ceiling/platform blocks at y=3
  // Supports the top redstone circuit (y=4) and seals the hallway roof
  b.fill([3, 3, 0], [6, 3, 3], "stone");
  b.fill([2, 3, 2], [2, 3, 3], "stone");
  b.fill([7, 3, 2], [7, 3, 3], "stone");

  // Support blocks for the lever-to-top wiring along x=0..2, z=0..3
  b.fill([1, 1, 1], [1, 1, 3], "stone");
  b.set([1, 2, 1], "stone");
  b.set([0, 3, 1], "stone");
  b.fill([0, 3, 0], [2, 3, 0], "stone");

  // Explicitly ensure critical redstone clearances are air
  b.carve([2, 3, 1]);
  b.carve([1, 4, 1]);
  b.carveBox([4, 1, 0], [5, 2, 3]);

  // --- Jeb Door Pistons (12 sticky pistons, starting retracted / door open) ---
  b.group("pistons", (p) => {
    // West side-pushing sticky pistons (A_west, facing east)
    for (const y of [1, 2]) {
      for (const z of [2, 3]) {
        p.set([2, y, z], "sticky_piston", { facing: "east", extended: false });
      }
    }

    // East side-pushing sticky pistons (A_east, facing west)
    for (const y of [1, 2]) {
      for (const z of [2, 3]) {
        p.set([7, y, z], "sticky_piston", { facing: "west", extended: false });
      }
    }

    // West front-pushing sticky pistons (B_west, facing south)
    for (const y of [1, 2]) {
      p.set([3, y, 2], "sticky_piston", { facing: "south", extended: false });
    }

    // East front-pushing sticky pistons (B_east, facing south)
    for (const y of [1, 2]) {
      p.set([6, y, 2], "sticky_piston", { facing: "south", extended: false });
    }
  });

  // --- 2x2 Stone Door Panels (retracted beside the hallway at z=3) ---
  b.group("door_panels", (d) => {
    for (const y of [1, 2]) {
      d.set([3, y, 3], "stone");
      d.set([6, y, 3], "stone");
    }
  });

  // --- Control Lever on the front of the stone wall ---
  b.set([1, 2, 5], "lever", {
    face: "wall",
    facing: "south",
    powered: false,
  });

  // --- Redstone Circuit ---
  b.group("redstone", (r) => {
    // Repeaters carry lever signal north from (1,2,4) without side-powering A_west at x=2
    r.set([1, 2, 3], "repeater", {
      facing: "south",
      delay: 1,
      locked: false,
      powered: false,
    });
    r.set([1, 2, 2], "repeater", {
      facing: "south",
      delay: 1,
      locked: false,
      powered: false,
    });

    // Step-up from (1,3,1) to (0,4,1) and run along z=0 to center input at (4..5, 4, 2)
    r.set([1, 3, 1], "redstone_wire", {
      west: "up",
      east: "side",
      north: "none",
      south: "none",
      power: 0,
    });
    r.set([0, 4, 1], "redstone_wire", {
      east: "side",
      north: "side",
      west: "none",
      south: "none",
      power: 0,
    });
    r.set([0, 4, 0], "redstone_wire", {
      south: "side",
      east: "side",
      north: "none",
      west: "none",
      power: 0,
    });
    for (const x of [1, 2, 3]) {
      r.set([x, 4, 0], "redstone_wire", {
        west: "side",
        east: "side",
        north: "none",
        south: "none",
        power: 0,
      });
    }
    r.set([4, 4, 0], "redstone_wire", {
      west: "side",
      south: "side",
      north: "none",
      east: "none",
      power: 0,
    });
    r.set([4, 4, 1], "redstone_wire", {
      north: "side",
      south: "side",
      east: "none",
      west: "none",
      power: 0,
    });

    // Center top dust powers B pistons once pushed into x=4..5, z=2
    r.set([4, 4, 2], "redstone_wire", {
      north: "side",
      east: "side",
      west: "side",
      south: "none",
      power: 0,
    });
    r.set([5, 4, 2], "redstone_wire", {
      west: "side",
      east: "side",
      north: "none",
      south: "none",
      power: 0,
    });

    // Outward 3-tick repeaters ensure B retracts before A retracts on open
    r.set([3, 4, 2], "repeater", {
      facing: "east",
      delay: 3,
      locked: false,
      powered: false,
    });
    r.set([6, 4, 2], "repeater", {
      facing: "west",
      delay: 3,
      locked: false,
      powered: false,
    });

    // Side dust powers A_west (x=2) and A_east (x=7) directly and via QC
    r.set([2, 4, 2], "redstone_wire", {
      east: "side",
      south: "side",
      north: "none",
      west: "none",
      power: 0,
    });
    r.set([2, 4, 3], "redstone_wire", {
      north: "side",
      south: "side",
      east: "none",
      west: "none",
      power: 0,
    });
    r.set([7, 4, 2], "redstone_wire", {
      west: "side",
      south: "side",
      north: "none",
      east: "none",
      power: 0,
    });
    r.set([7, 4, 3], "redstone_wire", {
      north: "side",
      south: "side",
      east: "none",
      west: "none",
      power: 0,
    });
  });
});
