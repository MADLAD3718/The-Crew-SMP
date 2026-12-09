import { BlockComponentTypes, Dimension, Vector3, world } from "@minecraft/server";
import { MinecraftBlockTypes } from "@minecraft/vanilla-data";

const RecordSounds: Record<string, string> = {
    "tcsmp:music_disc_drop_it": "record.drop_it",
    "tcsmp:music_disc_crackas": "record.crackas",
    "tcsmp:music_disc_puma_pants": "record.puma_pants",
    "tcsmp:music_disc_based_boys": "record.based_boys",
    "tcsmp:music_disc_obama": "record.obama",
    "tcsmp:music_disc_straight_facts": "record.straight_facts",
}

world.afterEvents.playerInteractWithBlock.subscribe(event => {
    const { block, beforeItemStack } = event, { dimension, location } = block;
    if (!beforeItemStack || !block.matches(MinecraftBlockTypes.Jukebox)) return;

    const recordPlayer = block.getComponent(BlockComponentTypes.RecordPlayer)!;
    if (!recordPlayer.isPlaying()) return;

    const recordSound = RecordSounds[beforeItemStack.typeId] as string | undefined;
    if (!recordSound || !world.getDynamicProperty("servermode")) return;

    displayRecordDescription(dimension, location, recordSound.replace('.', '_'));
});

function displayRecordDescription(dimension: Dimension, location: Vector3, descriptionKey: string): void {
    for (const player of dimension.getPlayers({ location, maxDistance: 64 })) {
        if (!player.isValid) continue;

        player.onScreenDisplay.setActionBar([
            "§dNow playing: ",
            { translate: `item.${descriptionKey}.desc` },
            "§r"
        ]);
    }
}
