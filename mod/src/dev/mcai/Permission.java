package dev.mcai;

import java.io.IOException;
import java.nio.file.*;
import java.util.*;
import fi.dy.masa.litematica.schematic.placement.SchematicPlacement;
import net.minecraft.core.BlockPos;

record Permission(Session.Request request, String dimension, String question, String name, String details,
                  SchematicPlacement placement, String fingerprint, long expires, SchematicUpdate update) {
    static final Set<String> ACTIONS = Set.of("update","preview","load","move","rotate","hide","show","unload","place");

    static Permission prepare(Session s, Session.Request req, String dimension) throws IOException {
        var args = req.args();
        String action = req.action();
        String here = Area.dimension(s.mc);
        if (!action.equals("preview") && !dimension.equals(here)) throw new IOException("Switch back to " + dimension);
        if (action.equals("update")) {
            var update = SchematicUpdate.prepare(s,args);
            return new Permission(req,dimension,"Update schematic?",update.name(),update.details(),
                update.target(),update.before(),req.time()+590000,update);
        }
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
            details = pose == null ? "Near " + s.anchor().toShortString() : pose.pos().toShortString() + " · " + pose.rotation() + "°";
            fingerprint = saved.digest();
        } else if (action.equals("load")) {
            Path file = Placements.libraryFile(args.getFirst());
            name = file.getFileName().toString();
            details = WorldQuery.pos(args,1).toShortString() + " · " + (args.size()>4 ? Integer.parseInt(args.get(4)) : 0) + "°";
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
                p = Placements.loaded().stream().filter(item -> item.getHashId().equals(id)).findFirst().orElse(null);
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
            if (action.equals("rotate")) details += " · " + Integer.parseInt(args.get(1)) + "°";
            if (action.equals("place")) {
                if (!p.isEnabled()) throw new IOException("Placement is disabled");
                details += " · " + latest.blocks().size() + " blocks";
            }
            fingerprint = p.getHashId() + ":" + p.isEnabled() + ":" + p.getRotation() + ":" + p.getMirror();
        }
        return create(req, dimension, question, name, details, p, fingerprint);
    }

    private static Permission create(Session.Request req, String dimension, String question, String name,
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
