import './index.css'
import TopNav from './sections/TopNav'
import Hero from './sections/Hero'
import CoreObjects from './sections/CoreObjects'
import ProductTour from './sections/ProductTour'
import Compare from './sections/Compare'
import Architecture from './sections/Architecture'
import DayWithGitMemo from './sections/DayWithGitMemo'
import Downloads from './sections/Downloads'
import Footer from './sections/Footer'

function App() {
  return (
    <div>
      <TopNav />
      <main>
        <Hero />
        <CoreObjects />
        <ProductTour />
        <Compare />
        <Architecture />
        <DayWithGitMemo />
        <Downloads />
      </main>
      <Footer />
    </div>
  )
}

export default App
