import { Link, Redirect, Route, Router, Switch, useRoute } from 'wouter'
import { Orders, OrderDetails } from './pages/Orders'
import { Products, ProductDetails } from './pages/Products'
import './App.css'

function Navigation() {
  const [orders] = useRoute('/orders/:id?')
  const [products] = useRoute('/products/:id?')

  return (
    <header>
      <nav className="container" aria-label="Main navigation">
        <Link href="/orders" aria-current={orders ? 'true' : undefined}>Orders</Link>
        <Link href="/products" aria-current={products ? 'true' : undefined}>Products</Link>
      </nav>
    </header>
  )
}

export default function App() {
  return (
    <Router>
      <Navigation />
      <main className="container">
        <Switch>
          <Route path="/"><Redirect to="/orders" replace /></Route>
          <Route path="/orders" component={Orders} />
          <Route path="/orders/:id">{({ id }) => <OrderDetails id={id} />}</Route>
          <Route path="/products" component={Products} />
          <Route path="/products/:id">{({ id }) => <ProductDetails id={id} />}</Route>
          <Route><h1>Page not found</h1></Route>
        </Switch>
      </main>
    </Router>
  )
}
