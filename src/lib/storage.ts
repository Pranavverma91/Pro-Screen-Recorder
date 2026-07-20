import localforage from 'localforage';

export interface SavedVideo {
  id: string;
  blob: Blob;
  name: string;
  createdAt: number;
  duration: number;
  format: string;
}

export interface VideoWithUrl extends SavedVideo {
  url: string;
}

const store = localforage.createInstance({
  name: 'pro-screen-recorder',
  storeName: 'videos'
});

export const saveVideoToDB = async (video: Omit<SavedVideo, 'id'>) => {
  const id = crypto.randomUUID();
  const newVideo = { ...video, id };
  await store.setItem(id, newVideo);
  return { ...newVideo, url: URL.createObjectURL(newVideo.blob) } as VideoWithUrl;
};

export const getVideosFromDB = async (): Promise<VideoWithUrl[]> => {
  const videos: VideoWithUrl[] = [];
  await store.iterate((value: any) => {
    videos.push({
      ...value,
      url: URL.createObjectURL(value.blob)
    });
  });
  return videos.sort((a, b) => b.createdAt - a.createdAt);
};

export const deleteVideoFromDB = async (id: string) => {
  await store.removeItem(id);
};

export const updateVideoInDB = async (id: string, updates: Partial<SavedVideo>) => {
  const video = await store.getItem<SavedVideo>(id);
  if (video) {
    const updated = { ...video, ...updates };
    await store.setItem(id, updated);
    return { ...updated, url: URL.createObjectURL(updated.blob) } as VideoWithUrl;
  }
  return null;
};

