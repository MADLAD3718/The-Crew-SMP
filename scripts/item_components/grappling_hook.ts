import { Vec3 } from "@madlad3718/mcveclib";
import { EntityDamageCause, GameMode, ItemCustomComponent, ItemLockMode, Player, system, TicksPerSecond, world } from "@minecraft/server";
import Definition from "../../behaviours/items/grappling_hook/grappling_hook.item.json";
import { clamp } from "../util";

const USE_TIME = TicksPerSecond * Definition["minecraft:item"].components["minecraft:shooter"].max_draw_duration;
const MAX_DURATION = TicksPerSecond * Definition["minecraft:item"].components["minecraft:use_modifiers"].use_duration;
const GRAPPLE_SOUNDS = [
    "grappling_hook.retract.short",
    "grappling_hook.retract.medium",
    "grappling_hook.retract.long",
];

world.afterEvents.itemReleaseUse.subscribe(event => {
    const { itemStack, source, useDuration } = event;
    if (!source.isValid ||
        itemStack?.typeId != "tcsmp:grappling_hook") return;

    source.stopSound("grappling_hook.loading.start");
    if (MAX_DURATION - useDuration < USE_TIME) return;

    const { inventory, dimension, location } = source;

    source.entityRidingOn?.ejectRider(source);

    const slot = inventory.container.getSlot(source.selectedSlotIndex);

    const empty_hook = itemStack.clone("tcsmp:empty_grappling_hook");
    empty_hook.lockMode = ItemLockMode.slot;
    slot.setItem(empty_hook);

    const view = source.getViewDirection(), head = source.getHeadLocation();
    const stake = dimension.spawnEntity("tcsmp:grappling_hook_stake", head);
    const seatEntity = dimension.spawnEntity("tcsmp:grappling_hook_seat", location);
    const playerSeat = dimension.spawnEntity("tcsmp:grappling_hook_seat", location);

    seatEntity.addRider(playerSeat);
    seatEntity.leashTo(stake);
    stake.setDynamicProperty("seat", seatEntity.id);

    const projectile = stake.projectile!;
    projectile.owner = source;
    projectile.shoot(Vec3.mul(view, 2));
    source.dimension.playSound("grappling_hook.shoot", head);

    const interval = system.runInterval(() => {
        if (stake.dimension.isChunkLoaded(stake.location) &&
            Vec3.distance(stake.location, source.getHeadLocation()) <= 48)
            return seatEntity.teleport(source.location);

        for (const entity of [seatEntity, playerSeat, stake])
            if (entity.isValid) entity.remove();

        const hook = slot.getItem()!.clone("tcsmp:grappling_hook");
        slot.setItem(hook);
        slot.lockMode = ItemLockMode.none;
        source.dimension.playSound("leashknot.untied", source.getHeadLocation());

        system.clearRun(interval);
    });
    stake.setDynamicProperty("rangeInterval", interval);
});

world.beforeEvents.entityHurt.subscribe(event => {
    const { damageSource } = event, { damagingEntity: stake } = damageSource;
    if (!stake?.isValid ||
        !stake.matches({ type: "tcsmp:grappling_hook_stake" })) return;

    event.cancel = true;
}, { allowedDamageCauses: [EntityDamageCause.projectile] });

world.afterEvents.projectileHitBlock.subscribe(event => {
    const { projectile: stake, source: player, dimension } = event;
    if (!stake.isValid || !player?.isValid || !(player instanceof Player) ||
        !stake.matches({ type: "tcsmp:grappling_hook_stake" })) return;

    // Only run the retraction trigger on first block hit.
    const rangeInterval = stake.getDynamicProperty("rangeInterval") as number | undefined;
    if (!rangeInterval) return;

    system.clearRun(rangeInterval);
    stake.setDynamicProperty("rangeInterval");

    const seatEntity = world.getEntity(stake.getDynamicProperty("seat") as string)!;
    seatEntity.teleport(Vec3.above(seatEntity.location, 0.1));

    const playerSeat = seatEntity.getRiders()[0];
    playerSeat.addRider(player);

    if (event.getBlockHit().block.typeId === "minecraft:end_gateway") {
        stake.teleport(player.location);
        dimension.playSound("leashknot.untied", player.getHeadLocation());
        return restoreGrapplingHook(player);
    }

    const head = player.getHeadLocation();
    dimension.playSound("leashknot.place", head);
    seatEntity.triggerEvent("tcsmp:retract");

    const dist = Vec3.distance(stake.location, head);
    const sound = GRAPPLE_SOUNDS[clamp(Math.floor(3 * dist / 48), 0, 2)];
    player.playSound(sound);

    const interval = system.runInterval(() => {
        if (playerSeat?.isValid && playerSeat.getRiders().length > 0) return;
        for (const entity of [playerSeat, seatEntity, stake])
            if (entity?.isValid) entity.remove();

        if (!player.isValid) return system.clearRun(interval);
        player.stopSound(sound);

        const slot = player.inventory.container.firstMatch(item => item.typeId === "tcsmp:empty_grappling_hook");
        if (!slot) return;

        const hook = slot.getItem()!.clone("tcsmp:grappling_hook");
        hook.lockMode = ItemLockMode.none;
        slot.setItem(player.getGameMode() === GameMode.Creative ? hook : hook.damage());

        if (!slot.hasItem()) dimension.playSound(
            "random.break", player.getHeadLocation(), { pitch: 0.9 }
        );
        else dimension.playSound("leashknot.untied", player.getHeadLocation());

        system.clearRun(interval);
    });
});

world.afterEvents.playerSpawn.subscribe(event => {
    const { player, initialSpawn } = event;
    if (!initialSpawn) return;

    const interval = system.runInterval(() => {
        if (!player.isValid) return;
        system.clearRun(interval);

        restoreGrapplingHook(player);
    });
});

/**
 * Finds and restores an empty Grappling Hook in a player's inventory.
 * @param player The player to restore a Grappling Hook for.
 */
function restoreGrapplingHook(player: Player): void {
    const inventory = player.inventory.container;
    const slot = inventory.firstMatch(item => item.typeId === "tcsmp:empty_grappling_hook");
    if (!slot) return;

    const playerSeat = player.entityRidingOn;
    const seat = playerSeat?.entityRidingOn;
    const stake = seat?.leashHolder;

    playerSeat?.ejectRider(player);

    for (const entity of [playerSeat, seat, stake])
        if (entity?.isValid) entity.remove();

    const hook = slot.getItem()!.clone("tcsmp:grappling_hook");
    hook.lockMode = ItemLockMode.none;

    slot.setItem(hook);
}

const grapplingHookComponent: ItemCustomComponent = {
    onUse({ source }) {
        if (!source.isValid) return;

        source.dimension.playSound("grappling_hook.loading.start", source.getHeadLocation());
    }
}

export default grapplingHookComponent;
