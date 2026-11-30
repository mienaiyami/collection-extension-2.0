import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
    AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import {
    ContextMenu,
    ContextMenuContent,
    ContextMenuItem,
    ContextMenuSeparator,
    ContextMenuTrigger,
} from "@/components/ui/context-menu";
import { useAppContext } from "@/features/layout/App";
import { useAppSetting } from "@/hooks/appSetting-provider";
import { useCollectionOperations } from "@/hooks/useCollectionOperations";
import { Reorder, motion } from "framer-motion";
import { Check, Plus } from "lucide-react";
import { useRef } from "react";
import { useTranslation } from "react-i18next";

/** Narrow row props for the collection list — no search-sort timestamps leak here. */
type CollectionRowItem = {
    id: UUID;
    title: string;
    itemLen: number;
    matchedViaItems?: boolean;
};

type PropType = {
    item: CollectionRowItem;
    /** True when this row is inside a reorder group. False in the virtual window. */
    inReorderGroup: boolean;
    onDragEnd: () => void;
    canDrag: boolean;
    isSelected: boolean;
    anySelected: boolean;
    changeSelected: (id: UUID, checked: boolean) => void;
    onShiftPlusClick: (id: UUID) => void;
    requestOpenMany: (urlCount: number, open: () => void) => void;
    onRemoveDuplicates: (collectionId: UUID) => void;
};

const Collection = ({
    item,
    inReorderGroup,
    onDragEnd,
    canDrag,
    isSelected,
    anySelected,
    changeSelected,
    onShiftPlusClick,
    requestOpenMany,
    onRemoveDuplicates,
}: PropType) => {
    const { openCollection } = useAppContext();
    const operations = useCollectionOperations();
    const { t } = useTranslation();
    const { appSetting } = useAppSetting();
    const draggingRef = useRef(false);

    const frame = (
        <>
            <AlertDialog>
                <ContextMenu>
                    <ContextMenuTrigger asChild>
                        <motion.div
                            className={`handle grid h-16 w-full grid-cols-[15%_60%_15%_10%] rounded-md border hover:bg-foreground/10 active:bg-foreground/20 data-[state=open]:bg-foreground/20 ${
                                isSelected ? "ring-2 ring-purple-700 dark:ring-purple-400" : ""
                            }`}
                            data-collection-id={item.id}
                            tabIndex={0}
                            onClick={() => {
                                !draggingRef.current && openCollection(item.id);
                            }}
                            onKeyDown={(e) => {
                                if ([" ", "Enter"].includes(e.key)) {
                                    e.preventDefault();
                                    if (e.target instanceof HTMLElement) openCollection(item.id);
                                }
                            }}
                        >
                            <Button
                                variant={"ghost"}
                                className="h-full w-full"
                                title={t("collections.addCurrentTab")}
                                onMouseUp={(e) => {
                                    e.stopPropagation();
                                }}
                                onKeyDown={(e) => {
                                    e.stopPropagation();
                                }}
                                onClick={(e) => {
                                    e.stopPropagation();
                                    operations.addActiveTabToCollection(item.id);
                                }}
                            >
                                <Plus />
                            </Button>
                            <div className="flex flex-col justify-center p-2">
                                <span className="truncate text-lg" title={item.title}>
                                    {item.title}
                                </span>
                                <span className="text-muted-foreground text-xs">
                                    {item.itemLen}{" "}
                                    {item.itemLen > 1
                                        ? t("collections.items")
                                        : t("collections.item")}
                                    {item.matchedViaItems ? (
                                        <span className="ml-1 text-primary">
                                            · {t("collections.matchedViaItems")}
                                        </span>
                                    ) : null}
                                </span>
                            </div>
                            <div />
                            <div className="grid h-full w-full cursor-default place-items-center">
                                <label
                                    onMouseUp={(e) => {
                                        e.stopPropagation();
                                    }}
                                    onClick={(e) => {
                                        e.stopPropagation();
                                        if (window.shiftKeyHeld) {
                                            e.preventDefault();
                                            onShiftPlusClick(item.id);
                                        }
                                    }}
                                    onKeyDown={(e) => {
                                        if ([" ", "Enter"].includes(e.key)) {
                                            e.preventDefault();
                                            e.stopPropagation();
                                            if (e.shiftKey) {
                                                onShiftPlusClick(item.id);
                                            } else e.currentTarget.click();
                                        }
                                    }}
                                    tabIndex={0}
                                    className="group flex h-full items-center justify-center focus:outline-none"
                                >
                                    <div
                                        className={`rounded-md border group-hover:border-foreground/20 ${
                                            isSelected ? "bg-purple-700 dark:bg-purple-400" : ""
                                        } ring-white group-focus:ring-2`}
                                    >
                                        <input
                                            type="checkbox"
                                            className="hidden"
                                            checked={isSelected}
                                            onChange={(e) => {
                                                changeSelected(item.id, e.currentTarget.checked);
                                            }}
                                        />
                                        <Check
                                            className="text-white"
                                            style={{
                                                visibility: isSelected ? "visible" : "hidden",
                                            }}
                                        />
                                    </div>
                                </label>
                            </div>
                        </motion.div>
                    </ContextMenuTrigger>
                    <ContextMenuContent
                        className="w-62"
                        onContextMenu={(e) => {
                            e.preventDefault();
                            if (e.target instanceof HTMLElement) e.target.click();
                        }}
                    >
                        <ContextMenuItem
                            onClick={() => {
                                requestOpenMany(item.itemLen, () => {
                                    void operations.openCollectionUrls([item.id], "tabs");
                                });
                            }}
                        >
                            {t("collections.openAll")}
                        </ContextMenuItem>
                        <ContextMenuItem
                            onClick={() => {
                                requestOpenMany(item.itemLen, () => {
                                    void operations.openCollectionUrls([item.id], "window");
                                });
                            }}
                        >
                            {t("collections.openAllInNewWindow")}
                        </ContextMenuItem>
                        <ContextMenuItem
                            onClick={() => {
                                requestOpenMany(item.itemLen, () => {
                                    void operations.openCollectionUrls([item.id], "incognito");
                                });
                            }}
                        >
                            {t("collections.openAllInIncognitoWindow")}
                        </ContextMenuItem>
                        <ContextMenuSeparator />
                        <ContextMenuItem
                            onSelect={() => {
                                onRemoveDuplicates(item.id);
                            }}
                        >
                            {t("collections.removeDuplicates")}
                        </ContextMenuItem>
                        <ContextMenuItem
                            onClick={() => {
                                void operations
                                    .copyCollectionText([item.id], appSetting.copyDataFormat)
                                    .then((text) => {
                                        if (text) void navigator.clipboard.writeText(text);
                                    });
                            }}
                        >
                            {t("collections.copyData")}
                        </ContextMenuItem>
                        <ContextMenuItem asChild>
                            <AlertDialogTrigger asChild>
                                <ContextMenuItem className="focus:bg-destructive focus:text-destructive-foreground">
                                    {t("collections.deleteCollection")}
                                </ContextMenuItem>
                            </AlertDialogTrigger>
                        </ContextMenuItem>
                    </ContextMenuContent>
                </ContextMenu>
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>
                            {t("collections.deleteCollectionTitle")}
                        </AlertDialogTitle>
                        <AlertDialogDescription>
                            {t("collections.deleteCollectionDescription", {
                                title: item.title,
                            })}
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel>{t("common.cancel")}</AlertDialogCancel>
                        <AlertDialogAction
                            onClick={() => {
                                operations.removeCollections(item.id);
                            }}
                            className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                        >
                            {t("common.delete")}
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </>
    );

    if (!inReorderGroup) return frame;
    return (
        <Reorder.Item
            value={item}
            whileDrag={{ backdropFilter: "blur(4px)" }}
            dragListener={canDrag && !anySelected}
            onDragStart={() => {
                draggingRef.current = true;
            }}
            onDragEnd={() => {
                draggingRef.current = false;
                if (canDrag) onDragEnd();
            }}
            transition={{ duration: 0.2 }}
        >
            {frame}
        </Reorder.Item>
    );
};

export default Collection;
