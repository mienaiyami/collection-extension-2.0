import { useAppContext } from "@/features/layout/App";
import { useAppSetting } from "@/hooks/appSetting-provider";
import { useCollectionOperations } from "@/hooks/useCollectionOperations";
import { useEffect, useLayoutEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import {
    type CollectionOrderItem,
    canDragList,
    filterAndSortCollections,
    normalizeSearchText,
} from "./logic";
import type {
    CollectionSearchMode,
    CollectionSearchSortBy,
    SearchSortOption,
    SortDir,
} from "./types";

export type { CollectionOrderItem, CollectionSearchMode };

/**
 * Collection View search/sort.
 * Mode, sort, direction, and filters-open come from {@link AppSettingType.collectionListView}.
 * Search text lives on App context so it survives open/close.
 */
export const useCollectionSearchSort = (collectionIndex: CollectionOrderItem[]) => {
    const { t } = useTranslation();
    const { collectionListSearch, setCollectionListSearch } = useAppContext();
    const { appSetting } = useAppSetting();
    const operations = useCollectionOperations();
    const listView = appSetting.collectionListView;

    const [collectionOrder, setCollectionOrder] = useState<CollectionOrderItem[]>([]);
    const [deepHits, setDeepHits] = useState<{ id: UUID; matchedViaItems: boolean }[] | null>(null);

    const patchListView = (patch: Partial<AppSettingType["collectionListView"]>) => {
        operations.setAppSetting({
            collectionListView: { ...listView, ...patch },
        });
    };

    const searchText = normalizeSearchText(collectionListSearch);
    const canDrag = canDragList(searchText, listView.sortBy);

    useLayoutEffect(() => {
        setCollectionOrder(collectionIndex.map((entry) => ({ ...entry })));
    }, [collectionIndex]);

    /* Deep search runs in the worker. Title search stays on the index in this page. */
    useEffect(() => {
        if (listView.searchMode !== "deep" || !searchText) {
            setDeepHits(null);
            return;
        }
        let cancelled = false;
        const timeout = setTimeout(() => {
            void operations.searchCollections(searchText).then((hits) => {
                if (!cancelled) setDeepHits(hits);
            });
        }, 200);
        return () => {
            cancelled = true;
            clearTimeout(timeout);
        };
    }, [listView.searchMode, operations.searchCollections, searchText]);
    const deepRestrict = useMemo(() => {
        if (listView.searchMode !== "deep" || !searchText || !deepHits) return undefined;
        return new Map(deepHits.map((hit) => [hit.id, hit.matchedViaItems]));
    }, [deepHits, listView.searchMode, searchText]);

    const collectionSearchModeOptions: SearchSortOption<CollectionSearchMode>[] = [
        { value: "title", label: t("collections.searchModeTitle") },
        { value: "deep", label: t("collections.searchModeDeep") },
    ];

    const collectionSortOptions: SearchSortOption<CollectionSearchSortBy>[] = [
        { value: "default", label: t("collections.sortDefault") },
        { value: "name", label: t("collections.sortName") },
        { value: "itemCount", label: t("collections.sortItemCount") },
        { value: "modified", label: t("collections.sortModified") },
        { value: "date", label: t("collections.sortDate") },
    ];

    /* Filter/sort can be O(n log n) over large lists — memoize for typing in the search box. */
    const visibleCollections = useMemo(
        () =>
            filterAndSortCollections(
                collectionOrder,
                undefined,
                searchText,
                listView.searchMode,
                listView.sortBy,
                listView.sortDir,
                deepRestrict
            ),
        [
            collectionOrder,
            deepRestrict,
            listView.searchMode,
            listView.sortBy,
            listView.sortDir,
            searchText,
        ]
    );

    return {
        canDrag,
        collectionOrder,
        controlsProps: {
            search: collectionListSearch,
            onSearchChange: setCollectionListSearch,
            placeholder: t("collections.searchCollectionsPlaceholder"),
            searchMode: listView.searchMode,
            onSearchModeChange: (searchMode: CollectionSearchMode) => patchListView({ searchMode }),
            searchModeOptions: collectionSearchModeOptions,
            defaultSearchMode: "title" as const,
            sortBy: listView.sortBy,
            onSortByChange: (sortBy: CollectionSearchSortBy) => patchListView({ sortBy }),
            sortOptions: collectionSortOptions,
            sortDir: listView.sortDir,
            onSortDirChange: (sortDir: SortDir) => patchListView({ sortDir }),
            defaultSortBy: "default" as const,
            filtersOpen: listView.filtersOpen,
            onFiltersOpenChange: (filtersOpen: boolean) => patchListView({ filtersOpen }),
        },
        search: collectionListSearch,
        searchText,
        setCollectionOrder,
        visibleCollections,
    };
};
