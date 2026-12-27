import { z } from "zod";

import { dynamicEnum, dynamicObject } from "../shared/dynamic-schema";

const CORSAIR_PLUGINS = ["gmail", "googlecalendar"] as const;

export const corsairPluginModel = dynamicEnum(CORSAIR_PLUGINS);

export type CorsairPlugin = z.infer<typeof corsairPluginModel>;

export const getIntegrationStatusInputModel = z.undefined();

export const getIntegrationStatusOutputModel = dynamicObject({
    gmail: () => z.boolean(),
    googlecalendar: () => z.boolean(),
    needsReconnect: () => z.array(corsairPluginModel),
});

export const getConnectUrlInputModel = dynamicObject({
    plugin: () => corsairPluginModel,
});

export type GetConnectUrlInputModel = z.infer<typeof getConnectUrlInputModel>;

export const getConnectUrlOutputModel = dynamicObject({
    url: () => z.string(),
});

export const disconnectInputModel = dynamicObject({
    plugin: () => corsairPluginModel,
});

export type DisconnectInputModel = z.infer<typeof disconnectInputModel>;

export const disconnectOutputModel = dynamicObject({
    success: () => z.literal(true),
});

export const getSyncRevisionInputModel = z.undefined();

export const getSyncRevisionOutputModel = dynamicObject({
    gmail: () => z.number(),
    googlecalendar: () => z.number(),
});
