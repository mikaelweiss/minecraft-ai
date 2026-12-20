package dev.mcai;

import java.io.IOException;
import java.nio.file.*;
import java.util.*;
import fi.dy.masa.litematica.schematic.placement.SchematicPlacement;
import net.minecraft.world.level.storage.LevelResource;

record Permission(Session.Request request, String dimension, String question, String name, String details,
                  SchematicPlacement placement, String fingerprint, long expires) {
    static final Set<String> ACTIONS = Set.of("snapshot", "place");

    static Permission prepare(Session s, Session.Request req, String dimension) throws IOException {
        var args = req.args();
        String action = req.action();
        String here = Area.dimension(s.mc);
        if (!dimension.equals(here)) throw new IOException("Switch back to " + dimension);
        if (action.equals("snapshot")) {
            var server = s.mc.getSingleplayerServer();
            if (server == null) throw new IOException("Full copies require single-player.");
            if (s.capturing || s.creative.editing) throw new IOException("A capture or edit is already running");
            if (args.size() != 0 && args.size() != 1 && args.size() != 6)
                throw new IOException("Specify a radius (1-31) or box corners X Y Z X2 Y2 Z2.");
            String scope;
            if (args.size() == 6) {
                var box = Area.box(s.mc, WorldQuery.pos(args, 0), WorldQuery.pos(args, 3));
                scope = box.min().toShortString() + " (" + box.size().getX() + "×" + box.size().getY() + "×" + box.size().getZ() + ")";
            } else {
                int radius = args.isEmpty() ? 12 : Integer.parseInt(args.getFirst());
                Area.current(s.mc, radius);
                scope = "Radius " + radius;
            }
            Path world = server.getWorldPath(LevelResource.ROOT).toAbsolutePath().normalize();
            String label = world.getFileName() == null ? "World" : world.getFileName().toString();
            return create(req, dimension, "Copy full world?", label, scope + " · pauses play", null, world.toString());
        }
        if (action.equals("place")) {
            if (!s.talking() || !s.canBuild())
                throw new IOException("Place blocks requires an active request in private Creative");
            var latest = s.placements.latest();
            if (latest == null) throw new IOException("No placement selected");
            var p = latest.placement;
            if (p == null || !Placements.loaded().contains(p)) throw new IOException("Unknown placement");
            if (p.isLocked()) throw new IOException("This placement is locked in Litematica");
            if (!p.isEnabled()) throw new IOException("Placement is disabled");
            String details = p.getOrigin().toShortString() + " · " + latest.blocks().size() + " blocks";
            String fingerprint = p.getHashId() + ":" + p.isEnabled() + ":" + p.getRotation() + ":" + p.getMirror();
            return create(req, dimension, "Place blocks?", p.getName(), details, p, fingerprint);
        }
        throw new IOException("Unsupported action");
    }

    static Permission create(Session.Request req, String dimension, String question, String name,
                             String details, SchematicPlacement p, String fingerprint) {
        return new Permission(req, dimension, question, name, details, p, fingerprint, req.time() + 590000);
    }

    String location() {
        return switch (dimension) {
            case "minecraft:overworld" -> "Overworld";
            case "minecraft:the_nether" -> "Nether";
            case "minecraft:the_end" -> "End";
            default -> dimension;
        } + " · " + details;
    }
}
