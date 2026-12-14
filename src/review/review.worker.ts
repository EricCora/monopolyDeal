import { request } from './host';

self.onmessage = ({ data }) => {
  self.postMessage(request(data?.opening, data?.index, data?.preview, data?.history));
};
