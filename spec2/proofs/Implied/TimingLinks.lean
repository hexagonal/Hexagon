import Implied.Sharing
namespace ConstraintStudy
namespace TimingLinks
open CallStudy Waiting Receivers Timing Numbers Closing Spine Cases

-- An owner supplies information to its answer. Separate nodes for other
-- facts require their own edges. A node can be passive in a feedback loop.
def link (d : Deps) (item owner : Nat) : Deps := fun i =>
  if i = item then owner :: d i else d i

theorem waitsForOwner (d xs ok i o g) (h : i ∈ xs)
    (ext : o ∉ group (link d i o) xs i) (wait : o ∉ doneAt (link d i o) xs ok) :
    pick (link d i o) xs ok i g = .pending [] := by
  have miss := outside (self (link d i o) xs i h) (z:=o) (by simp [link]) ext wait
  simp [pick,miss]

theorem permitted (d xs ok i) (h : i ∈ xs) :
    i ∈ doneAt d xs ok ↔
    (∀ y ∈ group d xs i, ok y = true) ∧
    (∀ y ∈ group d xs i, ∀ z ∈ d y, z ∉ group d xs i → z ∈ doneAt d xs ok) := by
  constructor
  · intro p
    exact ⟨fun _ m => (List.mem_filter.mp ((Waiting.finished ..).mp (together h m p)).1).2,
      fun y m z e a => ((Waiting.finished ..).mp p).2 z ((conditions ..).mpr (.inr ⟨⟨y,m,e⟩,a⟩))⟩
  · exact fun a => release h a.1 a.2

-- Only independent contributions belong in g.
theorem order (p : xs.Perm ys) (d i o ok g) :
    pick (link d i o) xs ok i g = pick (link d i o) ys ok i g :=
  choiceOrder p _ _ _ _

def make := link (fun _ => []) 0 1
def walk := link (fun x => if x = 1 then [0] else []) 0 1
def ask : Group := {relay with body := [], requests := num 3}
#guard finishLocal ask == .fixed 3
#guard pick make [0] allLocal 0 ask == .pending []
#guard pick make [1,0] allLocal 0 {ask with body := num 0} == .fixed 0
#guard pick make [0,1] allLocal 0 relay == .fixed 0
#guard pick walk [0,1] allLocal 0 {mapNumbers with inputs := num 0} == .fixed 0
#guard pick walk [0,1] allLocal 0 mapNumbers == .fixed 0
#guard pick walk [0,1] (fun i => i != 0) 0 mapNumbers == .pending []
#guard pick Receivers.pair [0,1] allLocal 0 mapNumbers == .pending []
#guard validate (.fixed 0) (num 3) [] == .reject
end TimingLinks
end ConstraintStudy
