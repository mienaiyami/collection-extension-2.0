export type CollectionOperation =
    | {
          type: "MAKE_NEW_COLLECTION";
          payload: {
              title: string;
              items?: CollectionItem[];
              fillByData?: {
                  activeTabId?: number;
                  activeWindowId?: number;
              };
          };
          response: { collection: Collection };
      }
    | {
          type: "REMOVE_COLLECTIONS";
          payload: UUID | UUID[];
          response: { removedCollections: string[]; removed: Collection[] };
      }
    | {
          type: "ADD_TO_COLLECTION";
          payload: {
              collectionId: UUID;
              items: CollectionItem | CollectionItem[];
          };
          response: { removedDuplicateCount: number };
      }
    | {
          type: "ADD_TAB_TO_COLLECTION";
          payload: {
              collectionId: UUID;
              /** required because by the time its queried in background.ts another tab might be active */
              tabId: number;
          };
          response: { removedDuplicateCount: number };
      }
    | {
          type: "ADD_ALL_TABS_TO_COLLECTION";
          payload: {
              collectionId: UUID;
              /** required because by the time its queried in background.ts another window might be active */
              windowId: number;
          };
          response: { removedDuplicateCount: number };
      }
    | {
          type: "REMOVE_FROM_COLLECTION";
          payload: { collectionId: UUID; itemId: UUID | UUID[] };
      }
    | {
          type: "REMOVE_COLLECTION_DUPLICATES";
          payload: {
              collectionIds: UUID[];
              keep: "newest" | "oldest";
          };
          response: { removedCount: number; collectionCount: number };
      }
    | {
          type: "UPDATE_COLLECTION_ITEM";
          payload: {
              collectionId: UUID;
              itemId: UUID;
              title: string;
              url: string;
              img: string;
              /** Null deletes the stored note. Messaging drops `undefined`, so null is the clear signal. */
              content: NonNullable<CollectionItem["content"]> | null;
              /** Null deletes the stored row tint. */
              color: NonNullable<CollectionItem["color"]> | null;
          };
          response: {
              previous: {
                  title: string;
                  url: string;
                  img: string;
                  content: NonNullable<CollectionItem["content"]> | null;
                  color: NonNullable<CollectionItem["color"]> | null;
              };
          };
      }
    | {
          type: "RENAME_COLLECTION";
          payload: { id: UUID; newName: string };
          response: {
              oldName: string;
              newName: string;
          };
      }
    | {
          type: "CHANGE_COLLECTION_ORDER";
          payload: UUID[];
      }
    | {
          type: "CHANGE_COLLECTION_ITEM_ORDER";
          payload: { colID: UUID; newOrder: UUID[] };
      }
    | {
          type: "SEARCH_COLLECTIONS";
          payload: { query: string };
          response: { hits: { id: UUID; matchedViaItems: boolean }[] };
      }
    | {
          type: "OPEN_COLLECTION_URLS";
          payload: {
              collectionIds: UUID[];
              /** When set, only these item ids are opened. They are matched inside collectionIds. */
              itemIds?: UUID[];
              target: "tabs" | "window" | "incognito";
          };
          response: { urlCount: number };
      }
    | {
          type: "COPY_COLLECTIONS";
          payload: { collectionIds: UUID[]; format: string };
          response: { text: string };
      }
    | {
          type: "EXPORT_DATA";
          payload?: never;
          response: { data: Collection[] };
      }
    | {
          type: "IMPORT_DATA";
          payload: Collection[];
      }
    | {
          type: "RESTORE_BACKUP";
          payload?: never;
      }
    | {
          type: "CREATE_LOCAL_BACKUP";
          payload?: never;
          response: {
              date: string;
          };
      }
    | {
          type: "SET_COLLECTIONS_DANGEROUSLY";
          payload: Collection[];
      }
    | {
          type: "SET_APP_SETTING";
          payload: Partial<AppSettingType>;
      }
    | {
          type: "GOOGLE_DRIVE_LOGIN_STATUS";
          payload?: never;
          response: { isLoggedIn: boolean };
      }
    | {
          type: "LOGIN_GOOGLE_DRIVE";
          payload?: never;
      }
    | {
          type: "LOGOUT_GOOGLE_DRIVE";
          payload?: never;
      }
    | {
          type: "GOOGLE_DRIVE_USER_INFO";
          payload?: never;
          response: GoogleDriveUserData | null;
      }
    | {
          type: "GOOGLE_DRIVE_SYNC_NOW";
          payload?: never;
      }
    | {
          type: "GET_GOOGLE_DRIVE_SYNC_STATE";
          payload?: never;
          response: SyncState;
      }
    | {
          type: "DELETE_ALL_LOCAL_COLLECTIONS_DATA";
          payload?: never;
      }
    | {
          type: "DELETE_ALL_GDRIVE_SYCNED_COLLECTION_DATA";
          payload?: never;
      };

export type BrowserMessage<T = unknown, R = unknown> = {
    type: string;
    payload?: T;
    response?: R;
};

export type CollectionMessage = BrowserMessage & CollectionOperation;

type OptionalResponseData<T> = T extends { response: unknown }
    ? { data: T["response"] }
    : { data?: never };

export type MessageResponse<
    T extends BrowserMessage = {
        type: string;
        payload?: unknown;
        response?: unknown;
    },
> =
    | ({
          success: true;
          message?: string;
      } & OptionalResponseData<T>)
    | {
          success: false;
          error: string;
      };

// export type CollectionResponse<T extends CollectionOperation> =
//     | ({
//           success: true;
//       } & OptionalResponseData<T>)
//     | {
//           success: false;
//           error: string;
//       };

export type OperationResponse<T extends BrowserMessage["type"]> = Promise<
    MessageResponse<Extract<BrowserMessage, { type: T }>>
>;
export type CollectionOperationResponse<T extends CollectionOperation["type"]> = T extends T
    ? Promise<MessageResponse<Extract<CollectionOperation, { type: T }>>>
    : never;
