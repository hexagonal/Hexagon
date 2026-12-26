import Matching.Lookup.Strict
namespace Must
open Visible Shape Strict Authority

-- Two-valued test on one normalised, directed argument position.
-- True means a proper widening is still possible. It does not select it.
def possible (b : Bool) : Shape → Shape → Bool
  | hole i, t => against true b i t
  | s, hole j => against false b j s
  | atom i, atom j => decide ((i,j) ∈ table false b)
  | app f a, app g c => wraps f && decide (f = g) && possible true a c
  | _, _ => false

theorem fixed (w : wraps f) (u : Sub) : act u f = f := by
  simp [wraps] at w
  rcases w with rfl|rfl|rfl|rfl <;> rfl

theorem possibleIff (b : Bool) (x y : Shape) (rx : regular x) (ry : regular y) :
    possible b x y ↔ ∃ u, Proper false b (act u x) (act u y) := by
  induction x generalizing b y with
  | hole i =>
    rw [possible,againstIff true b i y ry]
    exact ⟨fun ⟨s,h⟩ => ⟨s,reverse h⟩,fun ⟨s,h⟩ => ⟨s,reverse h⟩⟩
  | atom i =>
    cases y with
    | hole j => exact againstIff false b j (.atom i) rx
    | atom j =>
      rw [possible,decide_eq_true_eq]
      exact ⟨fun m => ⟨hole,.leaf m⟩,fun ⟨_,h⟩ => by cases h; assumption⟩
    | app => simp only [possible,act]; constructor <;> rintro h
             · contradiction
             · obtain ⟨_,a⟩ := h; cases a
  | app f a _ ih =>
    cases y with
    | hole j => exact againstIff false b j (.app f a) rx
    | atom => simp only [possible,act]; constructor <;> rintro h
              · contradiction
              · obtain ⟨_,p⟩ := h; cases p
    | app g c =>
      simp only [possible,Bool.and_eq_true,decide_eq_true_eq,ih true c rx.2 ry.2,act]
      constructor
      · rintro ⟨⟨w,rfl⟩,u,h⟩
        exact ⟨u,.lift ((rx.1 u).trans w) h⟩
      · rintro ⟨u,h⟩
        have aux {l r s t : Shape} (m : Proper false b (app l s) (app r t)) :
            wraps l ∧ wraps r ∧ l = r ∧ Proper false true s t := by
          cases m with
          | lift w p => exact ⟨w,w,rfl,p⟩
        obtain ⟨l,r,e,p⟩ := aux h
        rw [rx.1 u] at l
        rw [ry.1 u] at r
        rw [fixed l,fixed r] at e
        exact ⟨⟨l,e⟩,u,p⟩

def fits (x y : Shape) := x = y ∨ Proper false false x y
def forces (ps : Equations) (x y : Shape) :=
    ∀ u, solves u ps → fits (act u x) (act u y) → act u x = act u y

theorem necessary (m : Check.Best ps s) (a : regular (act s x)) (b : regular (act s y)) :
    possible false (act s x) (act s y) = false ↔ forces ps x y := by
  rw [←Bool.not_eq_true,possibleIff _ _ _ a b]
  constructor
  · intro no u h e
    rcases e with eq|p
    · exact eq
    · exact False.elim (no ⟨u,by rw [Sharing.fixed m h,Sharing.fixed m h]; exact p⟩)
  · rintro must ⟨u,p⟩
    rw [←comp,←comp] at p
    exact different p (must _ (Sharing.post m.1 u) (Or.inr p))

theorem strengthens (h : forces ps x y) (later : ∀ u, solves u qs → solves u ps) :
    forces qs x y := fun u v => h u (later u v)

-- If an equation is compulsory, moving it to ordinary unification
-- preserves exactly the solutions with this match. No success is implied.
theorem promote (h : forces ps x y) (u : Sub) :
    (solves u ps ∧ fits (act u x) (act u y)) ↔ solves u ((x,y)::ps) :=
  ⟨fun ⟨a,b⟩ => ⟨h u a b,a⟩, fun ⟨a,b⟩ => ⟨b,Or.inl a⟩⟩

theorem irreducible (h : Proper false b x y) : ¬ x = y := different h
end Must
