import Foundations.FixedSource
namespace Twice
open FixedSource Visible Shape
-- Four exact scalars and separate opaque atoms. Function and product
-- constructors use app. The same parameter occurs twice in the body.
-- 0, 1, 2, 3 denote Nat, Int, Dec and Rat in widening order.
def widen (i j : Nat) : Bool := decide (i = j ∨ (i ≤ j ∧ j ≤ 3))

def N := atom 0
def I := atom 1
def arrow (a b : Shape) := app (app (atom 10) a) b
def pair (a b : Shape) := app (app (atom 11) a) b
-- d and r are the domain and result of f, x is the other parameter.
def signature (d r x : Shape) := arrow (pair (arrow d r) x) r
def face := signature (hole 0) (hole 1) (hole 2)
def edges : Equations := [(hole 2,hole 0),(hole 1,hole 0)]
def header (d r : Nat) : Equations := [(hole 0,atom d),(hole 1,atom r)]

theorem noPin (facts : Equations) (k : Nat) (h : ∃ ρ, solves ρ facts ∧ ρ k = hole k)
    (s : Shape) : ¬ permitted widen facts (hole k) s := by
  obtain ⟨ρ,a,b⟩ := h
  rintro ⟨i,j,p,_,_⟩
  have e : ρ k = atom i := p ρ a
  rw [b] at e; contradiction

theorem openBody (ρ : Sub) :
    legal widen [] edges ρ ↔ ρ 2 = ρ 0 ∧ ρ 1 = ρ 0 := by
  have free (k : Nat) := noPin [] k ⟨hole,trivial,rfl⟩
  simp [legal,edges,solves,fits,free,act]

def set (d r x : Shape) : Sub
  | 0 => d | 1 => r | 2 => x | n+3 => hole (n+3)

theorem unannotated (t : Shape) :
    denotes widen [] edges face t ↔ ∃ a, signature a a a = t := by
  constructor
  · rintro ⟨ρ,h,rfl⟩
    obtain ⟨x,r⟩ := (openBody ρ).mp h
    refine ⟨ρ 0,?_⟩
    simp [face,signature,arrow,pair,act,x,r]
  · rintro ⟨a,rfl⟩
    exact ⟨set a a a,(openBody _).mpr ⟨rfl,rfl⟩,rfl⟩

theorem directed (d r : Nat) :
    permitted widen (header d r) (hole 1) (hole 0) ↔ widen r d = true := by
  constructor
  · rintro ⟨i,j,pi,pj,w⟩
    have h : solves (set (atom d) (atom r) (hole 2)) (header d r) := ⟨rfl,rfl,trivial⟩
    have e : atom r = atom i := pi _ h
    have f : atom d = atom j := pj _ h
    rw [atom.inj e,atom.inj f]; exact w
  · intro w; exact ⟨r,d,fun _ h => h.2.1,fun _ h => h.1,w⟩

theorem annotated (d r : Nat) (t : Shape) :
    denotes widen (header d r) edges face t ↔
    widen r d = true ∧ signature (atom d) (atom r) (atom d) = t := by
  have h := noPin (header d r) 2
    ⟨set (atom d) (atom r) (hole 2),⟨rfl,rfl,trivial⟩,rfl⟩ (hole 0)
  constructor
  · rintro ⟨ρ,⟨⟨hd,hr,_⟩,a,b,_⟩,rfl⟩
    have x : ρ 2 = ρ 0 := a.resolve_right h
    change ρ 0 = atom d at hd
    change ρ 1 = atom r at hr
    constructor
    · rcases b with e | w
      · change ρ 1 = ρ 0 at e
        rw [hr,hd] at e
        simp [atom.inj e,widen]
      · exact (directed d r).mp w
    · simp [face,signature,arrow,pair,act,x,hd,hr]
  · rintro ⟨w,rfl⟩
    exact ⟨set (atom d) (atom r) (atom d),⟨⟨rfl,rfl,trivial⟩,
      Or.inl rfl, Or.inr ((directed d r).mpr w),trivial⟩,rfl⟩

theorem witness :
    denotes widen (header 1 0) edges face (signature I N I) ∧
    ¬ denotes widen [] edges face (signature I N I) := by
  refine ⟨(annotated _ _ _).mpr ⟨rfl,rfl⟩,?_⟩
  simp [unannotated,signature,arrow,pair,I,N]
end Twice
