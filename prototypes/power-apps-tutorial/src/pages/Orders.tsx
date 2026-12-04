import { Link } from 'wouter'
import { DataView } from '../components/DataView'
import { getAllPages } from '../data/getAllPages'
import { Pai_ordersModel, Pai_ordersService } from '../generated'
import type { Pai_orders } from '../generated/models/Pai_ordersModel'

type Order = Pai_orders & {
  '_pai_product_value@OData.Community.Display.V1.FormattedValue'?: string
  'pai_orderdate@OData.Community.Display.V1.FormattedValue'?: string
  'pai_status@OData.Community.Display.V1.FormattedValue'?: string
}

const getOrders = () => getAllPages(Pai_ordersService.getAll<Order>, ['pai_orderdate desc', 'pai_orderid'])

function orderDate(order: Order) {
  return order['pai_orderdate@OData.Community.Display.V1.FormattedValue']
    ?? order.pai_orderdate?.slice(0, 10) ?? '—'
}

function orderStatus(order: Order) {
  return order['pai_status@OData.Community.Display.V1.FormattedValue']
    ?? order.pai_statusname ?? Pai_ordersModel.Pai_orderspai_status[order.pai_status] ?? '—'
}

export function Orders() {
  return (
    <DataView title="Orders" load={getOrders}>
      {(orders) => (
        <>
          <h1>Orders</h1>
          {orders.length === 0 ? <p>No orders found.</p> : (
            <table aria-label="Orders">
              <thead>
                <tr>
                  <th scope="col">Order</th>
                  <th scope="col">Date</th>
                  <th scope="col">Status</th>
                  <th scope="col" className="number">Quantity</th>
                </tr>
              </thead>
              <tbody>
                {orders.map((order) => (
                  <tr key={order.pai_orderid}>
                    <th scope="row"><Link href={`/orders/${order.pai_orderid}`}>{order.pai_id}</Link></th>
                    <td>{orderDate(order)}</td>
                    <td>{orderStatus(order)}</td>
                    <td className="number">{order.pai_quantity}</td>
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

export function OrderDetails({ id }: { id: string }) {
  return (
    <>
      <Link className="back-link" href="/orders">← All orders</Link>
      <DataView title="Order details" load={Pai_ordersService.get<Order>} id={id} key={id}>
        {(order) => (
          <>
            <h1>Order {order.pai_id}</h1>
            <dl>
              <dt>Date</dt>
              <dd>{orderDate(order)}</dd>
              <dt>Status</dt>
              <dd>{orderStatus(order)}</dd>
              <dt>Quantity</dt>
              <dd>{order.pai_quantity}</dd>
              <dt>Product</dt>
              <dd>
                {order._pai_product_value ? (
                  <Link href={`/products/${order._pai_product_value}`}>
                    {order['_pai_product_value@OData.Community.Display.V1.FormattedValue'] ?? 'View product'}
                  </Link>
                ) : 'No linked product'}
              </dd>
              <dt>Notes</dt>
              <dd>{order.pai_notes || '—'}</dd>
            </dl>
          </>
        )}
      </DataView>
    </>
  )
}
