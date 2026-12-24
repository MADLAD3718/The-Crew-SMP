import { Vec3 } from "@madlad3718/mcveclib";
import { Block, BlockCustomComponent, ButtonState, Dimension, Direction, InputButton, Player, system, Vector3, world } from "@minecraft/server";
import { CustomForm, ObservableBoolean, ObservableString } from "@minecraft/server-ui";

import { BlockEntityRegistry } from "../systems/block_entities";
import { NameRegistry } from "../systems/names";
import { WaystoneRegister, WaystoneRegistry } from "../systems/waystones";

type WaystoneParameters = {
    dimension: string
}

const waystoneComponent: BlockCustomComponent = {
    // Place is triggered for all multi-block parts
    onPlace({ block }) {
        if (block.permutation.getState("minecraft:multi_block_part") == 1)
            BlockEntityRegistry.spawn(block, "tcsmp:warp_crystal");
    },

    onPlayerInteract({ block, player, dimension }, parameters) {
        if (!player?.isValid) return;

        const { params } = parameters as { params: WaystoneParameters };

        if (dimension.id != params.dimension) return;
        const { permutation } = block;

        dimension.playSound("use.waystone", block.center());

        const states = permutation.getAllStates();
        const base = states["minecraft:multi_block_part"] === 0 ? block : block.below()!;
        const top = states["minecraft:multi_block_part"] === 0 ? block.above()! : block;

        if (!states["tcsmp:active"])
            return setupWaystone(base, top, player);

        const waystone = WaystoneRegistry.find(base)!;
        const sneakButtonState = player.inputInfo.getButtonState(InputButton.Sneak);
        if (sneakButtonState === ButtonState.Pressed && waystone.placer === player.id)
            return editWaystone(waystone, player);

        return useWaystone(waystone, player);
    },

    // Break is just triggered once for the multi-block part the player broke
    onBreak({ block, brokenBlockPermutation }) {
        const states = brokenBlockPermutation.getAllStates();
        BlockEntityRegistry.remove(
            states["minecraft:multi_block_part"] == 0 ? block.above()! : block
        );

        if (!states["tcsmp:active"]) return;

        const base = states["minecraft:multi_block_part"] == 0 ? block : block.below()!;
        WaystoneRegistry.remove(WaystoneRegistry.find(base)!);
    }
}

export default waystoneComponent;

function setupWaystone(base: Block, top: Block, player: Player): void {
    const nameInput = new ObservableString("", { clientWritable: true });
    const isPrivate = new ObservableBoolean(false, { clientWritable: true });
    const form = new CustomForm(player, { translate: "form.setup.waystone.title" })
        .textField({ translate: "form.setup.waystone.name" }, nameInput)
        .toggle({ translate: "form.setup.waystone.private" }, isPrivate)
        .divider().button({ translate: "form.setup.waystone.submit" }, () => {
            form.close();

            const name = nameInput.getData();
            const owner = isPrivate.getData() ? player.id : "";

            const waystone: WaystoneRegister = {
                name,
                owner,
                placer: player.id,
                dimension: player.dimension.id,
                location: base.location
            };

            if (!WaystoneRegistry.valid(waystone))
                return player.onScreenDisplay.setActionBar({ translate: "info.waystone.invalid", with: [waystone.name] });

            if (WaystoneRegistry.has(player, waystone))
                return player.onScreenDisplay.setActionBar({
                    translate: waystone.owner ? "info.waystone.preexists.private" : "info.waystone.preexists.global",
                    with: [waystone.name]
                });

            if (!findValidTeleportPosition(base.dimension, base.location))
                player.onScreenDisplay.setActionBar({
                    translate: "info.setup.waystone.position.invalid"
                });

            player.dimension.playSound("use.waystone", base.center());

            WaystoneRegistry.add(waystone);

            base.setPermutation(base.permutation.withState("tcsmp:active", true));
            top.setPermutation(top.permutation.withState("tcsmp:active", true));
        });
    form.show();
}

function useWaystone(originWaystone: WaystoneRegister, player: Player): void {
    const form = new CustomForm(player, { translate: "form.interact.waystone.title" });

    const registry = WaystoneRegistry.get(player);
    for (const targetWaystone of registry) {
        if (Vec3.equal(targetWaystone.location, originWaystone.location)) continue;
        form.button(targetWaystone.name, () => {
            form.close();
            tryTeleportToWaystone(player, originWaystone, targetWaystone).then(teleported => {
                if (!teleported) player.onScreenDisplay.setActionBar({
                    translate: "info.waystone.position.invalid",
                    with: [targetWaystone.name]
                });
            });
        }, {
            tooltip: {
                translate: targetWaystone.owner ? "form.interact.waystone.private" : "form.interact.waystone.global",
                with: [NameRegistry.getName(targetWaystone.owner) ?? ""]
            }
        });
    }
    form.show();
}

function editWaystone(waystone: WaystoneRegister, player: Player): void {
    const name_input = new ObservableString(waystone.name, { clientWritable: true });
    const is_private = new ObservableBoolean(!!waystone.owner, { clientWritable: true });
    const form = new CustomForm(player, { translate: "form.edit.waystone.title" })
        .textField({ translate: "form.setup.waystone.name" }, name_input)
        .toggle({ translate: "form.setup.waystone.private" }, is_private)
        .divider().button({ translate: "form.setup.waystone.submit" }, () => {
            form.close();

            const name = name_input.getData();
            const owner = is_private.getData() ? player.id : "";

            const new_waystone: WaystoneRegister = {
                name,
                owner,
                placer: player.id,
                dimension: player.dimension.id,
                location: waystone.location
            };

            if (!WaystoneRegistry.valid(new_waystone))
                return player.onScreenDisplay.setActionBar({ translate: "info.waystone.invalid", with: [waystone.name] });

            if (WaystoneRegistry.has(player, new_waystone))
                return player.onScreenDisplay.setActionBar({
                    translate: waystone.owner ? "info.waystone.preexists.private" : "info.waystone.preexists.global",
                    with: [waystone.name]
                });

            if (!findValidTeleportPosition(player.dimension, waystone.location))
                player.onScreenDisplay.setActionBar({
                    translate: "info.setup.waystone.position.invalid"
                });

            player.dimension.playSound("use.waystone", Vec3.add(waystone.location, Vec3.from(0.5)));

            WaystoneRegistry.remove(waystone);
            WaystoneRegistry.add(new_waystone);
        });
    form.show();
}

const WAYSTONE_TICK_RANGE = Vec3.from(8, 0, 8);

/**
 * Attempts to teleport a `player` to a `waystone`, finding a valid open spot 
 * and sending them there. If no valid spot is found the teleport will not occur.
 * @param player The player to teleport.
 * @param targetWaystone The waystone to teleport `player` to.
 * @returns `true` if the player was successfully teleported, `false` otherwise.
 */
async function tryTeleportToWaystone(player: Player, originWaystone: WaystoneRegister, targetWaystone: WaystoneRegister): Promise<boolean> {
    const { dimension } = player, center = targetWaystone.location;
    if (!world.tickingAreaManager.hasTickingArea(targetWaystone.name)) {
        await world.tickingAreaManager.createTickingArea(targetWaystone.name, {
            dimension, from: Vec3.sub(center, WAYSTONE_TICK_RANGE),
            to: Vec3.add(center, WAYSTONE_TICK_RANGE)
        });
    }

    const location = findValidTeleportPosition(dimension, center);
    if (!location) {
        world.tickingAreaManager.removeTickingArea(targetWaystone.name);
        return false;
    }

    // Create a ticking area around the player to have their pets teleport too.
    if (!world.tickingAreaManager.hasTickingArea(originWaystone.name)) {
        await world.tickingAreaManager.createTickingArea(originWaystone.name, {
            dimension, from: Vec3.sub(player.location, WAYSTONE_TICK_RANGE),
            to: Vec3.add(player.location, WAYSTONE_TICK_RANGE)
        });
    }

    player.playSound("waystone.teleport");
    player.camera.fade({
        fadeColor: { red: 0.914, green: 0.882, blue: 0.851 },
        fadeTime: {
            fadeInTime: 0.0,
            holdTime: 1.0,
            fadeOutTime: 0.8
        }
    });
    player.teleport(location);

    system.runTimeout(() => {
        if (world.tickingAreaManager.hasTickingArea(originWaystone.name))
            world.tickingAreaManager.removeTickingArea(originWaystone.name);

        if (world.tickingAreaManager.hasTickingArea(targetWaystone.name))
            world.tickingAreaManager.removeTickingArea(targetWaystone.name);
    }, 20);
    return true;
}

/**
 * Locates a valid position to teleport to surrounding a center point.
 * 
 * @throws This function will throw errors if the chunks surrounding
 * `location` are not loaded.
 * @param dimension The dimension the target location is in.
 * @param location The location of the teleportation target.
 * @returns A valid position to teleport to if it exists, else `undefined`.
 */
function findValidTeleportPosition(dimension: Dimension, location: Vector3): Vector3 | undefined {
    for (let dx = -1; dx <= 1; ++dx) {
        for (let dz = -1; dz <= 1; ++dz) {
            if (dx === 0 && dz === 0) continue;

            const origin = Vec3.add(location, Vec3.from(dx + 0.5, 1.96875, dz + 0.5));

            const rayCast = dimension.getBlockFromRay(origin, Vec3.Down, {
                maxDistance: 2,
                includeLiquidBlocks: false,
                includePassableBlocks: false
            });
            if (!rayCast || rayCast.face !== Direction.Up) continue;

            const hitPoint = Vec3.add(Vec3.One, Vec3.neg(rayCast.faceLocation), rayCast.block.location);
            const rayLength = origin.y - hitPoint.y;

            if (rayLength <= 2.0 && location.y >= rayCast.block.location.y)
                return hitPoint;
        }
    }

    return undefined;
}
