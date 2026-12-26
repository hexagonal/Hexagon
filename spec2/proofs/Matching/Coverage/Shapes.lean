import Foundations.Unifier
namespace Check
open Visible Shape

-- Finite, visible, strict products and binary sums. A leaf is an untested
-- position whose type can still contain variables. Hole and opaque heads
-- are treated as potentially inhabited. Tags 10,12,13 are Never, pair, sum.
def dead : Shape → Bool
  | .atom n => n == 10
  | .app (.app (.atom 12) l) r => dead l || dead r
  | .app (.app (.atom 13) l) r => dead l && dead r
  | _ => false

theorem stable (e : Shape) (σ : Sub) (h : dead e) : dead (act σ e) := by
  induction e using dead.induct with
  | case1 => exact h
  | case2 a b ha hb =>
    simp only [dead,Bool.or_eq_true] at h
    simp only [act,dead,Bool.or_eq_true]
    exact h.imp ha hb
  | case3 a b ha hb =>
    simp only [dead,Bool.and_eq_true] at h
    simp only [act,dead,Bool.and_eq_true]
    exact ⟨ha h.1,hb h.2⟩
  | case4 => rw [dead] at h <;> simp_all

inductive Form where
  | leaf (t : Shape)
  | product (a b : Form)
  | choice (a b : Form)
inductive Trace where
  | tip (t : Shape)
  | pair (a b : Trace)
  | left (a : Trace)
  | right (b : Trace)
  deriving Repr, DecidableEq

-- Reference enumeration for tests and proofs, not a compiler implementation.
def shapes : Form → List Trace
  | .leaf t => [.tip t]
  | .product a b => (shapes a).flatMap fun x => (shapes b).map (.pair x)
  | .choice a b => (shapes a).map .left ++ (shapes b).map .right

def live (permit : Shape → Bool) : Trace → Bool
  | .tip t => permit t
  | .pair a b => live permit a && live permit b
  | .left a | .right a => live permit a

-- Denote each admitted leaf by one abstract token. Every value at the same
-- leaf is indistinguishable for the fragment. The shape trace carries no data.
def Value (k : Shape → Bool) : Form → Type
  | .leaf t => Subtype (fun _ : Unit => k t = true)
  | .product a b => Value k a × Value k b
  | .choice a b => Sum (Value k a) (Value k b)

def trace {k : Shape → Bool} : (f : Form) → Value k f → Trace
  | .leaf t, _ => .tip t
  | .product a b, (x,y) => .pair (trace a x) (trace b y)
  | .choice a _, Sum.inl x => .left (trace a x)
  | .choice _ b, Sum.inr y => .right (trace b y)

theorem drawn {k : Shape → Bool} (f : Form) (x : Value k f) :
    trace f x ∈ shapes f ∧ live k (trace f x) := by
  induction f with
  | leaf t => exact ⟨by simp [shapes,trace],x.property⟩
  | product a b ha hb =>
    obtain ⟨x,y⟩ := x
    simp only [shapes,trace,List.mem_flatMap,List.mem_map,live,Bool.and_eq_true]
    exact ⟨⟨_,(ha x).1,_,(hb y).1,rfl⟩,(ha x).2,(hb y).2⟩
  | choice a b ha hb =>
    cases x with
    | inl x => simp [shapes,trace,live,ha x]
    | inr y => simp [shapes,trace,live,hb y]

theorem realised {k : Shape → Bool} (f : Form) (z : Trace)
    (hz : z ∈ shapes f) (h : live k z) : ∃ v : Value k f, trace f v = z := by
  induction f generalizing z with
  | leaf t =>
    simp only [shapes,List.mem_singleton] at hz
    subst z
    exact ⟨⟨(),h⟩,rfl⟩
  | product a b ha hb =>
    simp only [shapes,List.mem_flatMap,List.mem_map] at hz
    obtain ⟨x,hx,y,hy,rfl⟩ := hz
    simp only [live,Bool.and_eq_true] at h
    obtain ⟨u,rfl⟩ := ha x hx h.1
    obtain ⟨v,rfl⟩ := hb y hy h.2
    exact ⟨(u,v),rfl⟩
  | choice a b ha hb =>
    simp only [shapes,List.mem_append,List.mem_map] at hz
    rcases hz with ⟨x,hx,rfl⟩ | ⟨y,hy,rfl⟩
    · obtain ⟨u,rfl⟩ := ha x hx h
      exact ⟨Sum.inl u,rfl⟩
    · obtain ⟨v,rfl⟩ := hb y hy h
      exact ⟨Sum.inr v,rfl⟩

theorem refine_live {k k' : Shape → Bool} (h : ∀ t, k' t → k t) (z : Trace) :
    live k' z → live k z := by
  induction z with
  | tip t => exact h t
  | pair x y hx hy =>
    simp only [live,Bool.and_eq_true]
    exact fun ⟨a,b⟩ => ⟨hx a,hy b⟩
  | left _ ih | right _ ih => exact ih
end Check
