package dev.mcai;

import java.io.IOException;
import java.nio.file.*;
import java.util.*;
import fi.dy.masa.litematica.schematic.placement.SchematicPlacement;
import net.minecraft.core.BlockPos;
import net.minecraft.world.level.storage.LevelResource;

record Permission(Session.Request request, String dimension, String question, String name, String details,
                  SchematicPlacement placement, String fingerprint, long expires, SchematicUpdate update) {
    static final Set<String> ACTIONS = Set.of("snapshot","update","preview","load","gallery","move","rotate","hide","show","unload","place");

    static Permission prepare(Session s, Session.Request req, String dimension) throws IOException {
        var args = req.args();
        String action = req.action();
        String here = Area.dimension(s.mc);
        if (!action.equals("preview") && !dimension.equals(here)) throw new IOException("Switch back to " + dimension);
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
        if (action.equals("update")) {
            var update = SchematicUpdate.prepare(s,args);
            return new Permission(req,dimension,"Update schematic?",update.name(),update.details(),
                update.target(),update.before(),req.time()+590000,update);
        }
        if (action.equals("gallery")) return Placements.prepareGallery(s, req, dimension);
        String question = switch (action) {
            case "preview", "load" -> "Load schematic?";
            case "place" -> "Place blocks?";
            case "unload" -> "Unload schematic?";
            case "hide" -> "Disable placement?";
            case "show" -> "Enable placement?";
            case "move" -> "Move placement?";
            case "rotate" -> "Rotate placement?";
            default -> throw new IOException("Unsupported action");
        };
        String name, details, fingerprint;
        SchematicPlacement p = null;
        if (action.equals("preview")) {
            var saved = Library.saved(s.dir);
            name = saved.name();
            var pose = Placements.pose(s.dir, args);
            if (pose != null) Placements.rotation(pose.rotation());
            details = pose == null ? "Near " + s.anchor().toShortString() : pose.pos().toShortString() + " · " + pose.rotation() + "°";
            fingerprint = saved.digest();
        } else if (action.equals("load")) {
            Path file = Placements.libraryFile(args.getFirst());
            name = file.getFileName().toString();
            int rotation = args.size() > 4 ? Integer.parseInt(args.get(4)) : 0;
            Placements.rotation(rotation);
            details = WorldQuery.pos(args,1).toShortString() + " · " + rotation + "°";
            fingerprint = Library.hash(file);
        } else {
            var latest = s.placements.latest();
            if (action.equals("place") && (!s.talking() || !s.canBuild()))
                throw new IOException("Place blocks requires an active request in private Creative");
            if (action.equals("place") || args.isEmpty()) {
                if (latest == null) throw new IOException("No placement selected");
                p = latest.placement;
            } else {
                var id = UUID.fromString(args.getFirst());
                p = Placements.find(id);
                if (p == null && action.equals("show")) {
                    for (var owner : s.book.sessions.values()) {
                        if (!owner.ready) continue;
                        var plan = owner.placements.plans.get(id);
                        if (plan == null || !plan.dimension().equals(here)) continue;
                        return create(req, dimension, "Load schematic?", plan.name(),
                            (plan.pose() == null ? plan.target() : plan.pose().pos()).toShortString(), null,
                            Workspace.JSON.toJson(plan) + Library.hash(owner.placements.file(id)));
                    }
                }
            }
            if (p == null || !Placements.loaded().contains(p)) throw new IOException("Unknown placement");
            if (p.isLocked()) throw new IOException("This placement is locked in Litematica");
            name = p.getName();
            details = p.getOrigin().toShortString();
            if (action.equals("move")) details += " to " + p.getOrigin().offset(WorldQuery.pos(args,1)).toShortString();
            if (action.equals("rotate")) {
                int degrees = Integer.parseInt(args.get(1));
                Placements.rotation(degrees);
                details += " · " + degrees + "°";
            }
            if (action.equals("place")) {
                if (!p.isEnabled()) throw new IOException("Placement is disabled");
                details += " · " + latest.blocks().size() + " blocks";
            }
            fingerprint = p.getHashId() + ":" + p.isEnabled() + ":" + p.getRotation() + ":" + p.getMirror();
        }
        return create(req, dimension, question, name, details, p, fingerprint);
    }

    static Permission create(Session.Request req, String dimension, String question, String name,
                             String details, SchematicPlacement p, String fingerprint) {
        return new Permission(req, dimension, question, name, details, p, fingerprint, req.time() + 590000, null);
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
