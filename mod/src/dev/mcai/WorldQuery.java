package dev.mcai;

import java.util.*;
import net.minecraft.client.Minecraft;
import net.minecraft.client.multiplayer.ClientLevel;
import net.minecraft.core.BlockPos;
import net.minecraft.core.component.DataComponents;
import net.minecraft.core.registries.BuiltInRegistries;
import net.minecraft.resources.Identifier;
import net.minecraft.world.Container;
import net.minecraft.world.entity.Entity;
import net.minecraft.world.entity.EntityType;
import net.minecraft.world.entity.EquipmentSlot;
import net.minecraft.world.entity.LivingEntity;
import net.minecraft.world.entity.decoration.ArmorStand;
import net.minecraft.world.entity.item.ItemEntity;
import net.minecraft.world.entity.npc.villager.VillagerDataHolder;
import net.minecraft.world.entity.player.Inventory;
import net.minecraft.world.entity.player.Player;
import net.minecraft.world.item.ItemStack;
import net.minecraft.world.item.enchantment.ItemEnchantments;
import net.minecraft.world.level.ChunkPos;
import net.minecraft.world.level.block.entity.RandomizableContainerBlockEntity;
import net.minecraft.world.level.block.state.BlockState;
import net.minecraft.world.level.chunk.LevelChunk;
import net.minecraft.world.level.levelgen.Heightmap;
import net.minecraft.world.phys.Vec3;

final class WorldQuery {
    static final Map<ClientLevel, Set<ChunkPos>> loaded = new WeakHashMap<>();
    private static final int PAGE = 512;
    private static final int ENTITY_LIMIT = 128;
    private static final int DEFAULT_ENTITY_RADIUS = 32;
    private static final int MAX_ENTITY_RADIUS = 512;

    static BlockPos pos(List<String> args, int start) {
        return new BlockPos(Integer.parseInt(args.get(start)), Integer.parseInt(args.get(start+1)), Integer.parseInt(args.get(start+2)));
    }

    static String id(BlockState state) { return BuiltInRegistries.BLOCK.getKey(state.getBlock()).toString(); }

    static Map<String,Object> describe(BlockPos p, BlockState state) {
        var props = new TreeMap<String,String>();
        state.getValues().forEach(v -> props.put(v.property().getName(), v.valueName()));
        return Map.of("pos", Area.xyz(p), "id", id(state), "states", props);
    }

    static Map<String,Object> describeItem(ItemStack stack, int slot) {
        var item = new LinkedHashMap<String,Object>();
        if (slot >= 0) item.put("slot", slot);
        item.put("id", BuiltInRegistries.ITEM.getKey(stack.getItem()).toString());
        item.put("count", stack.getCount());
        if (stack.isDamageableItem() && stack.getMaxDamage() > 0) {
            int max = stack.getMaxDamage();
            item.put("durability", max - stack.getDamageValue());
            item.put("maxDurability", max);
        }
        var enchants = new TreeMap<String,Integer>();
        addEnchantments(enchants, stack.get(DataComponents.ENCHANTMENTS));
        addEnchantments(enchants, stack.get(DataComponents.STORED_ENCHANTMENTS));
        if (!enchants.isEmpty()) item.put("enchantments", enchants);
        return item;
    }

    private static void addEnchantments(Map<String,Integer> out, ItemEnchantments enchantments) {
        if (enchantments == null || enchantments.isEmpty()) return;
        for (var entry : enchantments.entrySet()) {
            int level = entry.getIntValue();
            if (level > 0) out.merge(entry.getKey().getRegisteredName(), level, Integer::max);
        }
    }

    static Map<String,Object> playerInventory(Player player) {
        if (player == null) throw new IllegalStateException("Player unavailable");
        var inv = player.getInventory();
        var hotbar = new ArrayList<Object>();
        for (int i = 0; i < Inventory.SELECTION_SIZE; i++) {
            var stack = inv.getItem(i);
            if (!stack.isEmpty()) hotbar.add(describeItem(stack, i));
        }
        var main = new ArrayList<Object>();
        for (int i = Inventory.SELECTION_SIZE; i < Inventory.INVENTORY_SIZE; i++) {
            var stack = inv.getItem(i);
            if (!stack.isEmpty()) main.add(describeItem(stack, i));
        }
        var armor = new LinkedHashMap<String,Object>();
        for (var slot : List.of(EquipmentSlot.HEAD, EquipmentSlot.CHEST, EquipmentSlot.LEGS, EquipmentSlot.FEET)) {
            var stack = player.getItemBySlot(slot);
            if (!stack.isEmpty()) armor.put(slot.getName(), describeItem(stack, -1));
        }
        var info = new LinkedHashMap<String,Object>();
        info.put("selectedSlot", inv.getSelectedSlot());
        info.put("hotbar", hotbar);
        info.put("main", main);
        info.put("armor", armor);
        var offhand = player.getOffhandItem();
        if (!offhand.isEmpty()) info.put("offhand", describeItem(offhand, -1));
        return info;
    }

    static void read(Session session, Session.Request req) {
        var mc = session.mc;
        var args = req.args();
        switch (req.action()) {
            case "find" -> session.search = new Search(mc, req);
            case "block" -> {
                var p = pos(args, 0);
                if (!mc.level.isInWorldBounds(p) || !mc.level.hasChunkAt(p)) throw new IllegalArgumentException("Position unavailable");
                session.reply(req, describe(p, mc.level.getBlockState(p)));
            }
            case "inventory" -> {
                if (args.size() == 1 && args.getFirst().equals("player")) {
                    session.reply(req, playerInventory(mc.player));
                    return;
                }
                if (args.size() != 3) throw new IllegalArgumentException("Use inventory player or inventory X Y Z");
                var p = pos(args, 0);
                if (!mc.level.isInWorldBounds(p)) throw new IllegalArgumentException("Position unavailable");
                var server = mc.getSingleplayerServer();
                if (server == null) {
                    session.reply(req, ContainerMemory.query(mc, p));
                    return;
                }
                if (!mc.level.hasChunkAt(p)) throw new IllegalArgumentException("Position unavailable");
                var key = mc.level.dimension();
                server.execute(() -> {
                    try {
                        var level = server.getLevel(key);
                        if (level == null || !level.hasChunkAt(p) || !(level.getBlockEntity(p) instanceof Container container))
                            throw new IllegalArgumentException("No loaded container at that position.");
                        if (container instanceof RandomizableContainerBlockEntity loot && loot.getLootTable() != null)
                            throw new IllegalArgumentException("Unopened loot container");
                        var items = new TreeMap<String,Integer>();
                        for (int i = 0; i < container.getContainerSize(); i++) {
                            var stack = container.getItem(i);
                            if (!stack.isEmpty()) items.merge(BuiltInRegistries.ITEM.getKey(stack.getItem()).toString(), stack.getCount(), Integer::sum);
                        }
                        session.reply(req, items);
                    } catch (Exception ex) { session.error(req, ex); }
                });
            }
            case "containers" -> {
                if (args.size() > 1) throw new IllegalArgumentException("Use: containers [RADIUS]");
                int radius = args.isEmpty() ? ContainerMemory.DEFAULT_RADIUS : parsePositiveInt(args.getFirst(), "Choose a positive radius.");
                session.reply(req, ContainerMemory.nearby(mc, radius));
            }
            case "heightmap" -> {
                int x = Integer.parseInt(args.get(0)), z = Integer.parseInt(args.get(1));
                int width = Integer.parseInt(args.get(2)), depth = Integer.parseInt(args.get(3));
                int step = args.size() > 4 ? Integer.parseInt(args.get(4)) : 1;
                if (step < 1 || width < 1 || depth < 1 || (long)width * depth > 65536)
                    throw new IllegalArgumentException("Use positive dimensions, up to 65536 samples per call.");
                Integer[][] rows = new Integer[depth][width];
                for (int dz = 0; dz < depth; dz++) for (int dx = 0; dx < width; dx++) {
                    int px = Math.addExact(x, Math.multiplyExact(dx,step)), pz = Math.addExact(z, Math.multiplyExact(dz,step));
                    var chunk = mc.level.getChunkSource().getChunkNow(px >> 4, pz >> 4);
                    if (chunk != null) rows[dz][dx] = chunk.getHeight(Heightmap.Types.WORLD_SURFACE, px & 15, pz & 15);
                }
                session.reply(req, Map.of("surfaceY", rows, "step", step));
            }
            case "region" -> {
                var box = Area.box(mc, pos(args,0), pos(args,3));
                var end = box.min().offset(box.size()).offset(-1,-1,-1);
                if (!mc.level.hasChunksAt(box.min(), end)) throw new IllegalArgumentException("Region not loaded");
                var counts = new TreeMap<String,Integer>();
                var blocks = new ArrayList<Object>();
                int offset = args.size() > 6 ? Integer.parseInt(args.get(6)) : 0, count = 0;
                for (var p : BlockPos.betweenClosed(box.min(), end)) {
                    var state = mc.level.getBlockState(p);
                    if (state.isAir()) continue;
                    counts.merge(id(state), 1, Integer::sum);
                    if (count++ >= offset && blocks.size() < PAGE) blocks.add(describe(p, state));
                }
                session.reply(req, Map.of("counts", counts, "blocks", blocks, "total", count, "offset", offset));
            }
            case "entities" -> session.reply(req, entities(mc, args));
            default -> throw new IllegalArgumentException("Unknown action");
        }
    }

    static Map<String,Object> entities(Minecraft mc, List<String> args) {
        if (mc.level == null || mc.player == null) throw new IllegalStateException("World unavailable");
        if (args.size() > 2) throw new IllegalArgumentException("Use: entities [RADIUS] [TYPE]");
        int radius = DEFAULT_ENTITY_RADIUS;
        String filterKey = null;
        EntityType<?> filter = null;
        if (args.size() == 1) {
            String first = args.getFirst();
            if (first.matches("[+-]?\\d+(?:\\.\\d+)?")) radius = parseRadius(first);
            else {
                filterKey = entityKey(first);
                filter = entityType(filterKey);
            }
        } else if (args.size() == 2) {
            radius = parseRadius(args.get(0));
            filterKey = entityKey(args.get(1));
            filter = entityType(filterKey);
        }
        return collectEntities(mc.level.entitiesForRendering(), mc.player, mc.player.position(), radius, filterKey, filter);
    }

    private static int parseRadius(String raw) {
        int radius;
        try { radius = Integer.parseInt(raw); }
        catch (NumberFormatException e) { throw new IllegalArgumentException("Choose a radius from 1 to " + MAX_ENTITY_RADIUS + " blocks."); }
        if (radius < 1 || radius > MAX_ENTITY_RADIUS)
            throw new IllegalArgumentException("Choose a radius from 1 to " + MAX_ENTITY_RADIUS + " blocks.");
        return radius;
    }

    private static int parsePositiveInt(String raw, String message) {
        int value;
        try { value = Integer.parseInt(raw); }
        catch (NumberFormatException e) { throw new IllegalArgumentException(message); }
        if (value < 1) throw new IllegalArgumentException(message);
        return value;
    }

    private static String entityKey(String raw) {
        return raw.contains(":") ? raw : "minecraft:" + raw;
    }

    private static EntityType<?> entityType(String key) {
        var id = Identifier.tryParse(key);
        if (id == null) throw new IllegalArgumentException("Unknown entity type " + key);
        return BuiltInRegistries.ENTITY_TYPE.getOptional(id)
            .orElseThrow(() -> new IllegalArgumentException("Unknown entity type " + key));
    }

    static Map<String,Object> collectEntities(Iterable<? extends Entity> all, Entity self, Vec3 origin,
            int radius, String filterKey, EntityType<?> filter) {
        double limitSq = (double) radius * radius;
        var counts = new TreeMap<String,Integer>();
        var matches = new ArrayList<Entity>();
        for (var entity : all) {
            if (entity == null || entity == self || entity.isRemoved()) continue;
            if (filter != null && entity.getType() != filter) continue;
            if (!(entity.distanceToSqr(origin) <= limitSq)) continue;
            counts.merge(BuiltInRegistries.ENTITY_TYPE.getKey(entity.getType()).toString(), 1, Integer::sum);
            matches.add(entity);
        }
        matches.sort(Comparator.comparingDouble((Entity e) -> e.distanceToSqr(origin)).thenComparingInt(Entity::getId));
        int limit = Math.min(matches.size(), ENTITY_LIMIT);
        var list = new ArrayList<Map<String,Object>>(limit);
        for (int i = 0; i < limit; i++) list.add(describeEntity(matches.get(i)));
        var result = new LinkedHashMap<String,Object>();
        result.put("radius", radius);
        if (filterKey != null) result.put("type", filterKey);
        result.put("total", matches.size());
        if (matches.size() > ENTITY_LIMIT) result.put("truncated", true);
        result.put("counts", counts);
        result.put("entities", list);
        return result;
    }

    static Map<String,Object> describeEntity(Entity entity) {
        var info = new LinkedHashMap<String,Object>();
        info.put("type", BuiltInRegistries.ENTITY_TYPE.getKey(entity.getType()).toString());
        var p = entity.position();
        info.put("pos", new double[]{round2(p.x), round2(p.y), round2(p.z)});
        var custom = entity.getCustomName();
        if (custom != null) info.put("customName", custom.getString());
        if (entity instanceof Player player) info.put("name", player.getPlainTextName());
        if (entity instanceof LivingEntity living && !(living instanceof ArmorStand)) {
            if (living.isBaby()) info.put("baby", true);
            float health = living.getHealth(), max = living.getMaxHealth();
            if (Float.isFinite(health) && health >= 0) {
                info.put("health", round2(health));
                if (Float.isFinite(max) && max > 0) info.put("maxHealth", round2(max));
            }
        }
        if (entity instanceof VillagerDataHolder holder) {
            var data = holder.getVillagerData();
            if (data != null) {
                if (data.profession() != null)
                    data.profession().getRegisteredNameIfPresent().ifPresent(prof -> info.put("profession", prof));
                info.put("level", data.level());
                if (data.type() != null)
                    data.type().getRegisteredNameIfPresent().ifPresent(t -> info.put("villagerType", t));
            }
        }
        if (entity instanceof ItemEntity dropped) {
            var stack = dropped.getItem();
            if (!stack.isEmpty()) {
                info.put("item", BuiltInRegistries.ITEM.getKey(stack.getItem()).toString());
                info.put("count", stack.getCount());
            }
        }
        return info;
    }

    private static double round2(double value) { return Math.round(value * 100.0) / 100.0; }

    static final class Search {
        final Session.Request request;
        final ClientLevel level;
        final String block;
        final net.minecraft.world.level.block.Block match;
        final int offset;
        final Iterator<ChunkPos> chunks;
        final List<int[]> positions = new ArrayList<>();
        int count, scanned, skipped;
        Search(Minecraft mc, Session.Request req) {
            request = req;
            level = mc.level;
            var key = req.args().getFirst();
            block = key.contains(":") ? key : "minecraft:" + key;
            match = BuiltInRegistries.BLOCK.getOptional(net.minecraft.resources.Identifier.parse(block))
                .orElseThrow(() -> new IllegalArgumentException("Unknown block " + block));
            if (match.defaultBlockState().isAir()) throw new IllegalArgumentException("Use region for empty spaces");
            offset = req.args().size() > 1 ? Integer.parseInt(req.args().get(1)) : 0;
            var list = new ArrayList<>(loaded.getOrDefault(level, Set.of()));
            list.sort(Comparator.comparingInt(ChunkPos::x).thenComparingInt(ChunkPos::z));
            chunks = list.iterator();
        }

        boolean step(Session session) {
            if (level != session.mc.level) throw new IllegalStateException("Dimension changed during search");
            long deadline = System.nanoTime() + 2_000_000;
            while (chunks.hasNext()) {
                var p = chunks.next();
                var chunk = level.getChunkSource().getChunkNow(p.x(), p.z());
                if (chunk == null) skipped++;
                else scan(chunk);
                if (System.nanoTime() > deadline) return false;
            }
            session.reply(request, Map.of("block", block, "positions", positions, "total", count,
                "offset", offset, "chunks", scanned, "unloaded", skipped));
            return true;
        }

        private void scan(LevelChunk chunk) {
            scanned++;
            var sections = chunk.getSections();
            for (int i = 0; i < sections.length; i++) {
                var section = sections[i];
                if (section.hasOnlyAir() || !section.maybeHas(s -> s.is(match))) continue;
                int y0 = chunk.getSectionYFromSectionIndex(i) * 16;
                for (int y=0; y<16; y++) for (int z=0; z<16; z++) for (int x=0; x<16; x++) {
                    if (!section.getBlockState(x,y,z).is(match)) continue;
                    if (count++ >= offset && positions.size() < PAGE)
                        positions.add(new int[]{chunk.getPos().getMinBlockX()+x, y0+y, chunk.getPos().getMinBlockZ()+z});
                }
            }
        }
    }
}
