import { Toaster } from "@/components/ui/sonner";
import type { CollectionIndexEntry } from "@/features/collections/storage/library-shape";
import {
    collectionRecordKey,
    isCollectionRecordKey,
} from "@/features/collections/storage/library-shape";
import {
    loadPageLibraryIndex,
    readPageCollection,
} from "@/features/collections/storage/read-library";
import CollectionItemView from "@/features/collections/view/CollectionItemView";
import CollectionView from "@/features/collections/view/CollectionView";
import TopBar from "@/features/layout/TopBar";
import { AppSettingProvider } from "@/hooks/appSetting-provider";
import { ThemeProvider } from "@/hooks/theme-provider";
import { CollectionOperationsProvider } from "@/hooks/useCollectionOperations";
import type React from "react";
import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState } from "react";
import type Browser from "webextension-polyfill";

type AppContextType = {
    collectionIndex: CollectionIndexEntry[];
    /** The collection currently open, or null on the list screen. */
    openCollectionRecord: Collection | null;
    inCollectionView: UUID | null;
    openCollection: (uuid: UUID | null) => void;
    /** Survives the list unmounting when a collection opens. Scroll writes do not re-render. */
    scrollPosRef: React.MutableRefObject<number>;
    setOpenColOnCreate: React.Dispatch<React.SetStateAction<null | UUID>>;
    /** Session-only Collection View search; survives open/close of a collection. */
    collectionListSearch: string;
    setCollectionListSearch: React.Dispatch<React.SetStateAction<string>>;
};

const AppContext = createContext<AppContextType | null>(null);

export const useAppContext = () => {
    const context = useContext(AppContext);
    if (!context) throw new Error("AppContextProvider not used.");
    return context;
};

const App = () => {
    const [collectionIndex, setCollectionIndex] = useState<CollectionIndexEntry[]>([]);
    const [openCollectionRecord, setOpenCollectionRecord] = useState<Collection | null>(null);
    const [inCollectionView, setInCollectionView] = useState<UUID | null>(null);
    const [openColOnCreate, setOpenColOnCreate] = useState<null | UUID>(null);
    const [libraryTick, setLibraryTick] = useState(0);

    const scrollPosRef = useRef(0);
    const inCollectionViewRef = useRef(inCollectionView);
    inCollectionViewRef.current = inCollectionView;
    const [collectionListSearch, setCollectionListSearch] = useState("");

    useLayoutEffect(() => {
        if (import.meta.env.DEV) {
            throw new Error("Removing DEV mode. 2025/01/23");
            // setCollectionData(testData);
        }
        void loadPageLibraryIndex().then((nextIndex) => {
            setCollectionIndex(nextIndex);
            setLibraryTick((tick) => tick + 1);
        });

        const onStorageChangeListener = (changes: {
            [key: string]: Browser.Storage.StorageChange;
        }) => {
            const indexChanged =
                changes.storageVersion || changes.collectionIndex || changes.collectionData;
            if (indexChanged) {
                void loadPageLibraryIndex().then((nextIndex) => {
                    setCollectionIndex(nextIndex);
                    setLibraryTick((tick) => tick + 1);
                });
            }
            const openId = inCollectionViewRef.current;
            if (!openId) return;
            const recordChange = changes[collectionRecordKey(openId)];
            if (recordChange?.newValue) {
                setOpenCollectionRecord(recordChange.newValue as Collection);
                return;
            }
            if (
                changes.collectionData ||
                Object.keys(changes).some(
                    (key) => isCollectionRecordKey(key) && key.endsWith(openId)
                )
            ) {
                setLibraryTick((tick) => tick + 1);
            }
        };
        window.browser.storage.local.onChanged.addListener(onStorageChangeListener);
        return () => {
            window.browser.storage.local.onChanged.removeListener(onStorageChangeListener);
        };
    }, []);

    useEffect(() => {
        if (!inCollectionView) {
            setOpenCollectionRecord(null);
            return;
        }
        /* libraryTick retriggers this read when storage changes for the same open collection. */
        void libraryTick;
        let cancelled = false;
        void readPageCollection(inCollectionView).then((record) => {
            if (!cancelled) setOpenCollectionRecord(record ?? null);
        });
        return () => {
            cancelled = true;
        };
    }, [inCollectionView, libraryTick]);

    useLayoutEffect(() => {
        const onShiftHeld = (e: KeyboardEvent) => {
            if (e.repeat) return;
            if (e.shiftKey) {
                window.shiftKeyHeld = true;
            }
        };
        const onShiftReleased = (e: KeyboardEvent) => {
            if (e.key === "Shift") {
                window.shiftKeyHeld = false;
            }
        };

        window.addEventListener("keydown", onShiftHeld);
        window.addEventListener("keyup", onShiftReleased);
        return () => {
            window.removeEventListener("keydown", onShiftHeld);
            window.removeEventListener("keyup", onShiftReleased);
        };
    }, []);

    useLayoutEffect(() => {
        // it is slow now compared to the previous version because
        // it have to wait for changes from background.ts
        if (openColOnCreate) {
            openCollection(openColOnCreate);
            setOpenColOnCreate(null);
        }
    }, [openColOnCreate]);

    const openCollection = (uuid: UUID | null) => {
        if (uuid) {
            const index = collectionIndex.findIndex((entry) => entry.id === uuid);
            if (index >= 0) setInCollectionView(uuid);
            else console.error(`openCollection: Collection with id ${uuid} not found.`);
        } else if (inCollectionView) {
            setInCollectionView(null);
        }
    };

    return (
        <ThemeProvider>
            <AppSettingProvider>
                <AppContext.Provider
                    value={{
                        collectionIndex,
                        openCollectionRecord,
                        inCollectionView,
                        openCollection,
                        scrollPosRef,
                        setOpenColOnCreate,
                        collectionListSearch,
                        setCollectionListSearch,
                    }}
                >
                    <CollectionOperationsProvider>
                        {/* The list fills the panel under the top bar. Windowed rows do not stretch the page. */}
                        <div className="flex h-full w-full flex-col border">
                            <TopBar />
                            <div className="min-h-0 flex-1">
                                {inCollectionView ? <CollectionItemView /> : <CollectionView />}
                            </div>
                        </div>
                    </CollectionOperationsProvider>
                </AppContext.Provider>
            </AppSettingProvider>
            <Toaster richColors />
        </ThemeProvider>
    );
};

export default App;
