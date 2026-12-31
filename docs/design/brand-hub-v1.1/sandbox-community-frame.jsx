import {createRoot} from 'react-dom/client';
import {useState,useRef} from 'react';
import {MemoryRouter,Routes,Route,Outlet} from 'react-router-dom';
import {CardCommunity} from './features/community/CardCommunity';
import {bind} from './app/card-api';
import './visual-language.css';
import './theme.css';
import './styles.css';
import './features/mosh/mosh.css';
import './app/card.css';

function Feed({card,posts}){
  const [data,update]=useState({posts});
  const [detail,show]=useState();
  const modal=useRef();
  function destination(event){
    const link=event.target.closest('a');
    if(!link)return;
    event.preventDefault();
    const post=data.posts.find(p=>p.original===link.href||p.product.url===link.href);
    if(!post)return;
    show({post,original:post.original===link.href});
    modal.current.showModal();
  }
  const p=detail?.post;
  return <div className="shell registered-shell mosh-shell">
    <div className="page-content" onClick={destination}>
      <Outlet context={{card,data,update,reload:()=>{}}}/>
    </div>
    <dialog ref={modal} aria-label="Sandbox destination" style={{width:'88%',maxWidth:370,margin:'auto',border:0,borderRadius:20,padding:22}}>
      {p&&<>
        <small>Amazon · Sandbox</small>
        <h2 style={{margin:'12px 0'}}>{detail.original?p.title:p.product.title}</h2>
        {detail.original?<><p>{p.author} · {p.rating} stars</p><p>{p.body}</p></>:
          <><p>ASIN {p.product.asin}</p>{p.product.imageUrl&&<img src={p.product.imageUrl} alt="" style={{maxHeight:200,margin:'auto'}}/>}</>}
        <button style={{padding:'10px 18px',marginTop:16,background:'#222',color:'white',borderRadius:24}} onClick={()=>modal.current.close()}>Close</button>
      </>}
    </dialog>
  </div>;
}
function receive(event){
  if(event.source!==parent||event.origin!==location.origin||!event.ports[0]||!event.data?.card)return;
  window.removeEventListener('message',receive);
  bind(event.ports[0]);
  const {card,posts}=event.data;
  createRoot(document.getElementById('root')).render(posts.length?
    <MemoryRouter initialEntries={['/p/'+card.sn+'/community']}>
      <Routes><Route element={<Feed card={card} posts={posts}/>}><Route path="*" element={<CardCommunity/>}/></Route></Routes>
    </MemoryRouter>:<main style={{padding:24}}><h2>Community is hidden</h2><p>There are no visible reviews for this channel.</p></main>);
}
window.addEventListener('message',receive);
