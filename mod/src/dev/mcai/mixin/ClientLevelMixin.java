package dev.mcai.mixin;

import dev.mcai.FinishedPreview;
import net.minecraft.client.multiplayer.ClientLevel;
import net.minecraft.core.BlockPos;
import net.minecraft.world.level.block.state.BlockState;
import net.minecraft.world.phys.Vec3;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;

@Mixin(value = ClientLevel.class, remap = false)
public abstract class ClientLevelMixin {
    @Inject(method = "setServerVerifiedBlockState", at = @At("HEAD"), remap = false)
    private void mcai$onServerVerifiedBlockState(BlockPos pos, BlockState state, int flags, CallbackInfo ci) {
        FinishedPreview.onServerBlockUpdate((ClientLevel) (Object) this, pos);
    }

    @Inject(method = "syncBlockState", at = @At("HEAD"), remap = false)
    private void mcai$onSyncBlockState(BlockPos pos, BlockState state, Vec3 pos2, CallbackInfo ci) {
        FinishedPreview.onServerBlockUpdate((ClientLevel) (Object) this, pos);
    }
}
