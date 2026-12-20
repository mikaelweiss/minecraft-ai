package dev.mcai.mixin;

import dev.mcai.LeaveAloneMask;
import fi.dy.masa.litematica.render.schematic.ChunkMeshDataSchematic;
import fi.dy.masa.litematica.render.schematic.ChunkRenderDataSchematic;
import fi.dy.masa.litematica.render.schematic.ChunkRendererSchematicVbo;
import fi.dy.masa.litematica.util.OverlayType;
//? if >=26.4 {
import fi.dy.masa.litematica.render.schematic.ChunkRenderDispatcherBufferPack;
import fi.dy.masa.litematica.render.schematic.block.BlockModelRendererSchematic;
import fi.dy.masa.litematica.render.schematic.block.FluidModelRendererSchematic;
import fi.dy.masa.litematica.render.schematic.block.IBlockOutputSchematic;
import fi.dy.masa.litematica.render.schematic.cache.ChunkCacheSchematic;
//? } else {
/*import fi.dy.masa.litematica.render.schematic.BlockModelRendererSchematic;
import fi.dy.masa.litematica.render.schematic.ChunkCacheSchematic;
import fi.dy.masa.litematica.render.schematic.ChunkRenderDispatcherBuffers;
import fi.dy.masa.litematica.render.schematic.FluidModelRendererSchematic;
import fi.dy.masa.litematica.render.schematic.IBlockOutputSchematic;
*///? }
import net.minecraft.client.renderer.chunk.VisGraph;
import net.minecraft.core.BlockPos;
import net.minecraft.world.level.block.state.BlockState;
import net.minecraft.world.phys.Vec3;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.Unique;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.Redirect;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfoReturnable;

@Mixin(value = ChunkRendererSchematicVbo.class, remap = false)
public abstract class ChunkRendererSchematicVboMixin {
    @Unique
    private final BlockPos.MutableBlockPos mcai$overlayPos = new BlockPos.MutableBlockPos();
    @Unique
    private boolean mcai$hasOverlayPos;

    //? if >=26.4 {
    @Inject(
        method = "renderBlocksAndOverlay",
        at = @At(
            value = "INVOKE",
            target = "Lfi/dy/masa/litematica/render/schematic/ChunkRendererSchematicVbo;getOverlayType(Lnet/minecraft/world/level/block/state/BlockState;Lnet/minecraft/world/level/block/state/BlockState;)Lfi/dy/masa/litematica/util/OverlayType;"
        ),
        remap = false
    )
    private void mcai$captureOverlayPos(
        BlockModelRendererSchematic blockRenderer,
        FluidModelRendererSchematic fluidRenderer,
        BlockPos pos,
        ChunkRenderDataSchematic renderData,
        ChunkMeshDataSchematic meshData,
        ChunkRenderDispatcherBufferPack buffers,
        IBlockOutputSchematic output,
        Vec3 cameraPos,
        VisGraph visGraph,
        CallbackInfo ci
    ) {
        this.mcai$overlayPos.set(pos);
        this.mcai$hasOverlayPos = true;
    }
    //? } else {
    /*@Inject(
        method = "renderBlocksAndOverlay",
        at = @At(
            value = "INVOKE",
            target = "Lfi/dy/masa/litematica/render/schematic/ChunkRendererSchematicVbo;getOverlayType(Lnet/minecraft/world/level/block/state/BlockState;Lnet/minecraft/world/level/block/state/BlockState;)Lfi/dy/masa/litematica/util/OverlayType;"
        ),
        remap = false
    )
    private void mcai$captureOverlayPos(
        BlockModelRendererSchematic blockRenderer,
        FluidModelRendererSchematic fluidRenderer,
        BlockPos pos,
        ChunkRenderDataSchematic renderData,
        ChunkMeshDataSchematic meshData,
        ChunkRenderDispatcherBuffers buffers,
        IBlockOutputSchematic output,
        Vec3 cameraPos,
        VisGraph visGraph,
        CallbackInfo ci
    ) {
        this.mcai$overlayPos.set(pos);
        this.mcai$hasOverlayPos = true;
    }
    *///? }

    //? if >=26.4 {
    @Redirect(
        method = "renderOverlay",
        at = @At(
            value = "INVOKE",
            target = "Lfi/dy/masa/litematica/render/schematic/cache/ChunkCacheSchematic;getBlockState(Lnet/minecraft/core/BlockPos;)Lnet/minecraft/world/level/block/state/BlockState;"
        ),
        remap = false
    )
    //? } else {
    /*@Redirect(
        method = "renderOverlay",
        at = @At(
            value = "INVOKE",
            target = "Lfi/dy/masa/litematica/render/schematic/ChunkCacheSchematic;getBlockState(Lnet/minecraft/core/BlockPos;)Lnet/minecraft/world/level/block/state/BlockState;"
        ),
        remap = false
    )
    *///? }
    private BlockState mcai$captureOverlayNeighborPos(ChunkCacheSchematic cache, BlockPos pos) {
        this.mcai$overlayPos.set(pos);
        this.mcai$hasOverlayPos = true;
        return cache.getBlockState(pos);
    }

    @Inject(method = "getOverlayType", at = @At("RETURN"), cancellable = true, remap = false)
    private void mcai$suppressUntouchedExtraOverlay(
        BlockState stateSchematic,
        BlockState stateClient,
        CallbackInfoReturnable<OverlayType> cir
    ) {
        if (!this.mcai$hasOverlayPos) return;
        this.mcai$hasOverlayPos = false;
        if (cir.getReturnValue() == OverlayType.EXTRA
            && stateSchematic.isAir()
            && LeaveAloneMask.isUntouched(this.mcai$overlayPos)) {
            cir.setReturnValue(OverlayType.NONE);
        }
    }
}
