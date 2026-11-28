'use strict';
window.homeFeed=(()=>{
  const core=window.homeFeedCore;
  const owner=()=>window.customerAccount?.user?.id||'';
  let currentOwner=null, history, pool=null, ordered, first=null, epoch=0;
  const cardProducts=new Map(), observed=new WeakSet(), visibleTimers=new Map(), impressions=new Set();
  const openedHost=()=>document.querySelector('#home-recent');
  const accountHistory=()=>shopApi('customer-home-history').catch(()=>null);
  function historyStore(id=currentOwner??owner(),initial){
    if(currentOwner!==id){
      currentOwner=id;
      history=core.createHistory(id,{
        read:key=>localStorage.getItem(key),write:(key,data)=>{
          if(currentOwner===id)localStorage.setItem(key,JSON.stringify(core.mergeHistory([JSON.parse(localStorage.getItem(key)||'{}'),JSON.parse(data)])));
        },isCurrent:()=>currentOwner===id,
        fetch:async()=>{const result=initial||await accountHistory();if(result?.owner!==id)throw Error('History owner changed');return result;},
        send:async(account,events,enabled)=>{
          const response=await fetch('/api/index.php?action=customer-home-history',{
            method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json','X-CSRF-Token':shopCsrf},
            body:JSON.stringify({owner:account,events,enabled}),keepalive:true,
          });
          if(!response.ok)throw Error('History sync failed');
          return response.json();
        },
      });
    }
    return history;
  }
  function renderRecent(){
    const host=openedHost();if(!host)return;
    const home=pathIsHome();
    const recent=home?Object.entries(history?.current().opened||{}).filter(([id,item])=>!window.productPolicyBlocked({id,name:item.name})).slice(0,6):[];
    host.querySelector('ul').replaceChildren(...recent.map(([id,item])=>{
      const row=document.createElement('li'), link=document.createElement('a');
      link.href='/v/'+id;link.textContent=item.name;row.append(link);return row;
    }));
    const settings=host.querySelector('.home-history-settings');
    settings.hidden=!home||!currentOwner;
    settings.querySelector('input').checked=history?.syncEnabled()===true;
    host.hidden=!recent.length&&settings.hidden;
  }
  function pathIsHome(){return location.pathname==='/'&&supplierHomeDeals();}
  async function publicPage(page, full=false){
    const pending=page===1&&full?window.gostoreFirstDeals:null;
    if(pending)window.gostoreFirstDeals=null;
    const response=(await pending)||await fetch('/api/index.php?action=supplier-deals&page='+page+(full?'&pool=1':''),{credentials:'omit'});
    const result=await response.json();
    if(!response.ok)throw Error(result.error||'Хямдралын мэдээллийг ачаалж чадсангүй.');
    return result;
  }
  async function load(page){
    const version=epoch;
    first??=publicPage(1,true).catch(error=>{first=null;throw error;});
    const [result,account]=await Promise.all([first,currentOwner===null?accountHistory():null]);
    if(version!==epoch)return load(page);
    const store=historyStore(account?.owner??currentOwner??owner(),account);
    const snapshot=await store.load();
    if(version!==epoch)return load(page);
    renderRecent();
    if(result.scope!=='home_deals_pool')return page===1?result:publicPage(page);
    if(!ordered){
      pool=result;
      ordered=core.orderProducts(pool.products.filter(p=>!window.productPolicyBlocked(p)),snapshot.seen);
    }
    const products=supplierHomeNewYearShelf()?ordered.filter(p=>p.new_year_deal!==true):ordered;
    return {...pool,...core.pageProducts(products,page),total:products.length};
  }
  const observer=typeof IntersectionObserver==='function'?new IntersectionObserver(entries=>{
    for(const entry of entries){
      const card=entry.target,id=card.dataset.homeProduct;
      if(!entry.isIntersecting||entry.intersectionRatio<.5){clearTimeout(visibleTimers.get(card));visibleTimers.delete(card);continue;}
      if(impressions.has(id)||visibleTimers.has(card))continue;
      visibleTimers.set(card,setTimeout(()=>{
        visibleTimers.delete(card);
        const product=cardProducts.get(id);
        if(!card.isConnected||document.hidden||!pathIsHome()||!product||impressions.has(id)||document.querySelector('dialog[open]'))return;
        impressions.add(id);historyStore().mark([product]);observer.unobserve(card);
      },800));
    }
  },{threshold:.5}):null;
  function observe(grid,products){
    if(!pathIsHome()||!['supplier-grid','new-year-deals-grid'].includes(grid.id))return;
    products.forEach(p=>cardProducts.set(p.id,p));
    for(const card of grid.querySelectorAll('[data-home-product]')){
      if(observed.has(card)||impressions.has(card.dataset.homeProduct))continue;
      observed.add(card);observer?.observe(card);
    }
  }
  document.addEventListener('click',event=>{
    const card=event.target.closest('a[href^="/v/"]')?.closest('[data-home-product]');
    if(!card||!pathIsHome())return;
    const product=cardProducts.get(card.dataset.homeProduct);
    if(product){const store=historyStore();store.mark([product],true);void store.flush();renderRecent();}
  });
  document.addEventListener('change',async event=>{
    const input=event.target;if(!input.matches?.('[data-home-sync]'))return;
    const status=input.closest('.home-history-settings').querySelector('[role="status"]');
    input.disabled=true;status.textContent='';
    try{await historyStore().setSync(input.checked);renderRecent();}
    catch{status.textContent='Тохиргоог хадгалж чадсангүй.';renderRecent();}
    finally{input.disabled=false;}
  });
  window.addEventListener('pagehide',()=>void history?.flush());
  window.addEventListener('gostore-customer-changed',()=>{
    if(currentOwner===null||owner()===currentOwner)return;
    if(currentOwner)try{localStorage.removeItem('gostore-home-history-v1:'+currentOwner);}catch{}
    epoch++;ordered=null;impressions.clear();historyStore(owner());
    if(pathIsHome())void loadSupplier(1);
    else renderRecent();
  });
  return {load,observe,renderRecent,seasonalProducts:()=>ordered?.filter(p=>p.new_year_deal===true)};
})();
