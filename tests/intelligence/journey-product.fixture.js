// Local provider response only. Let the actual sandboxed product frame render and handle input.
const product=document.querySelector('shopify-context')
product.append(product.querySelector('template').content.cloneNode(true))
for(const [key,value] of Object.entries({
  title:'Mango Solstice',description:'Mango. '.repeat(380)+'Not for sale.',
  'selectedOrFirstAvailableVariant.id':'123','selectedOrFirstAvailableVariant.price.amount':'14.99',
  'selectedOrFirstAvailableVariant.availableForSale':'true','selectedOrFirstAvailableVariant.price.currencyCode':'USD'
})) product.querySelector('shopify-data[query="product.'+key+'"]').textContent=value
