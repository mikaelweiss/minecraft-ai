package dev.mcai;

import com.mojang.blaze3d.platform.NativeImage;
import fi.dy.masa.litematica.schematic.LitematicaSchematic;
import java.io.IOException;
import java.nio.file.Path;
import java.util.Arrays;
import net.minecraft.core.BlockPos;
import net.minecraft.world.level.EmptyBlockGetter;

final class Thumbnail {
    static final int SIZE = 160;
    private final int[] pixels = new int[SIZE*SIZE];
    private final int[] depth = new int[SIZE*SIZE];
    private double scale, centerX, centerY;

    NativeImage render(Path path) throws IOException {
        var schematic = LitematicaSchematic.createFromFile(path.getParent(),path.getFileName().toString());
        if (schematic == null) throw new IOException("Unreadable schematic");
        Arrays.fill(depth,Integer.MIN_VALUE);
        double left = Double.MAX_VALUE, right = -left, top = left, bottom = -top;
        for (String name : schematic.getAreaPositions().keySet()) {
            var min = minimum(schematic,name);
            var max = min.offset(schematic.getSubRegionContainer(name).getSize());
            left = Math.min(left,min.getX()-max.getZ());
            right = Math.max(right,max.getX()-min.getZ());
            top = Math.min(top,(min.getX()+min.getZ())*.5-max.getY());
            bottom = Math.max(bottom,(max.getX()+max.getZ())*.5-min.getY());
        }
        scale = (SIZE-6)/Math.max(1,Math.max(right-left,bottom-top));
        centerX = (SIZE-(left+right)*scale)/2;
        centerY = (SIZE-(top+bottom)*scale)/2;
        for (String name : schematic.getAreaPositions().keySet()) {
            var min = minimum(schematic,name);
            var region = schematic.getSubRegionContainer(name);
            var size = region.getSize();
            for (int y=0;y<size.getY();y++) {
                if (Thread.currentThread().isInterrupted()) throw new IOException("Canceled");
                for (int z=0;z<size.getZ();z++) for (int x=0;x<size.getX();x++) {
                    var state = region.get(x,y,z);
                    if (state.isAir()) continue;
                    if (x+1<size.getX() && y+1<size.getY() && z+1<size.getZ()
                            && !region.get(x+1,y,z).isAir() && !region.get(x,y+1,z).isAir() && !region.get(x,y,z+1).isAir()) continue;
                    int rgb = state.getMapColor(EmptyBlockGetter.INSTANCE,BlockPos.ZERO).col;
                    cube(x+min.getX(),y+min.getY(),z+min.getZ(),rgb == 0 ? 0xa8c6ce : rgb);
                }
            }
        }
        var image = new NativeImage(SIZE,SIZE,true);
        for (int i=0;i<pixels.length;i++) image.setPixel(i%SIZE,i/SIZE,pixels[i]);
        return image;
    }

    private static BlockPos minimum(LitematicaSchematic s, String name) {
        var size = s.getAreaSize(name);
        return s.getSubRegionPosition(name).offset(Math.min(0,size.getX()+1), Math.min(0,size.getY()+1), Math.min(0,size.getZ()+1));
    }

    private void cube(int x, int y, int z, int rgb) {
        double cx = centerX + (x-z)*scale, cy = centerY + ((x+z)*.5-y)*scale;
        int distance = x+y+z;
        double radius = Math.max(.75,scale);
        for (int j=Math.max(0,(int)(cy-radius));j<Math.min(SIZE,cy+radius);j++) {
            for (int i=Math.max(0,(int)(cx-radius));i<Math.min(SIZE,cx+radius);i++) {
                int index = j*SIZE+i;
                if (depth[index] >= distance) continue;
                double u = (i+.5-cx)/radius, v = (j+.5-cy)/radius;
                if (Math.abs(u)>1 || Math.abs(v)+Math.abs(u)*.5>1) continue;
                int light = v <= -Math.abs(u)*.5 ? 255 : u<0 ? 205 : 155;
                pixels[index] = 0xff000000 | ((rgb>>16 & 255)*light/255)<<16
                    | ((rgb>>8 & 255)*light/255)<<8 | (rgb & 255)*light/255;
                depth[index] = distance;
            }
        }
    }
}
