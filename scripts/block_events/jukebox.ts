import { Vec3 } from "@madlad3718/mcveclib";
import { BlockComponentTypes, system, world } from "@minecraft/server";
import { MinecraftBlockTypes } from "@minecraft/vanilla-data";

const RecordMap: Record<string, string> = {};
const RecordSounds: Record<string, string> = {
    "tcsmp:music_disc_drop_it": "record.drop_it",
    "tcsmp:music_disc_crackas": "record.crackas",
    "tcsmp:music_disc_puma_pants": "record.puma_pants",
    "tcsmp:music_disc_based_boys": "record.based_boys",
    "tcsmp:music_disc_obama": "record.obama",
    "tcsmp:music_disc_straight_facts": "record.straight_facts",
}

world.beforeEvents.playerInteractWithBlock.subscribe(event => {
    const { block } = event, { dimension, location } = block;
    if (!block.matches(MinecraftBlockTypes.Jukebox)) return;

    const recordPlayer = block.getComponent(BlockComponentTypes.RecordPlayer)!;
    if (!recordPlayer.isPlaying()) {
        if (!event.itemStack) return;

        const recordSound = RecordSounds[event.itemStack.typeId];
        if (!recordSound) return;

        RecordMap[Vec3.toString(location)] = event.itemStack.typeId;

        // Actionbar message recreation in place until https://mojira.dev/BDS-23085 is fixed.
        if (world.getDynamicProperty("servermode")) {
            const descKey = recordSound.replace('.', '_');

            system.run(() => {
                for (const player of dimension.getPlayers({
                    location: block.center(), maxDistance: 64
                })) if (player.isValid) player.onScreenDisplay.setActionBar([
                    "§dNow playing: ", { translate: `item.${descKey}.desc` }, "§r"
                ]);
            });
        }
    }
    else RecordMap[Vec3.toString(location)] = recordPlayer.getRecord()!.typeId;
});

world.afterEvents.playerInteractWithBlock.subscribe(event => {
    const { block } = event, { dimension, location } = block;
    if (!block.matches(MinecraftBlockTypes.Jukebox)) return;

    const stringLocation = Vec3.toString(location);
    const recordPlayer = block.getComponent(BlockComponentTypes.RecordPlayer);
    const sound = RecordSounds[RecordMap[stringLocation] ?? "none"];
    if (!sound) return;

    if (recordPlayer?.isPlaying())
        dimension.playSound(sound, block.center());
    else {
        for (const player of dimension.getPlayers({
            location: block.center(), maxDistance: 64
        })) if (player.isValid) player.stopSound(sound);
    }
});

world.beforeEvents.playerBreakBlock.subscribe(event => {
    const { block } = event, { location } = block;

    const recordPlayer = block.getComponent(BlockComponentTypes.RecordPlayer);
    if (!recordPlayer?.isPlaying()) return;

    RecordMap[Vec3.toString(location)] = recordPlayer.getRecord()!.typeId;
}, { blockTypes: [MinecraftBlockTypes.Jukebox] });

world.afterEvents.playerBreakBlock.subscribe(event => {
    const { block } = event, { dimension, location } = block;

    const stringLocation = Vec3.toString(location);
    const sound = RecordSounds[RecordMap[stringLocation]];
    for (const player of dimension.getPlayers({
        location: block.center(), maxDistance: 64
    })) if (player.isValid) player.stopSound(sound);
}, { blockTypes: [MinecraftBlockTypes.Jukebox] });
