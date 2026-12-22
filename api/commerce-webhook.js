import hooks from '../lib/commerce-webhook.cjs';
import storage from '../lib/commerce-store.cjs';
export async function POST(request){
  return hooks.handle(request,storage.clients);
}
