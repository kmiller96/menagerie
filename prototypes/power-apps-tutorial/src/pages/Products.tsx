import { Link } from 'wouter'
import { DataView } from '../components/DataView'
import { getAllPages } from '../data/getAllPages'
import { Pai_productsService } from '../generated'
import type { Pai_products } from '../generated/models/Pai_productsModel'

type Product = Pai_products & {
  'pai_price@OData.Community.Display.V1.FormattedValue'?: string
}

const getProducts = () => getAllPages(Pai_productsService.getAll<Product>, ['pai_name', 'pai_productid'])

function productPrice(product: Product) {
  return product['pai_price@OData.Community.Display.V1.FormattedValue']
    ?? product.pai_price?.toLocaleString(undefined, { minimumFractionDigits: 2 }) ?? '—'
}

export function Products() {
  return (
    <DataView title="Products" load={getProducts}>
      {(products) => (
        <>
          <h1>Products</h1>
          {products.length === 0 ? <p>No products found.</p> : (
            <table aria-label="Products">
              <thead>
                <tr>
                  <th scope="col">Product</th>
                  <th scope="col" className="number">Price</th>
                  <th scope="col" className="number">Available</th>
                </tr>
              </thead>
              <tbody>
                {products.map((product) => (
                  <tr key={product.pai_productid}>
                    <th scope="row"><Link href={`/products/${product.pai_productid}`}>{product.pai_name}</Link></th>
                    <td className="number">{productPrice(product)}</td>
                    <td className="number">{product.pai_available}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </>
      )}
    </DataView>
  )
}

export function ProductDetails({ id }: { id: string }) {
  return (
    <>
      <Link className="back-link" href="/products">← All products</Link>
      <DataView title="Product details" load={Pai_productsService.get<Product>} id={id} key={id}>
        {(product) => (
          <>
            <h1>{product.pai_name}</h1>
            <dl>
              <dt>Price</dt>
              <dd>{productPrice(product)}</dd>
              <dt>Available</dt>
              <dd>{product.pai_available}</dd>
              <dt>Description</dt>
              <dd>{product.pai_description || '—'}</dd>
            </dl>
          </>
        )}
      </DataView>
    </>
  )
}
